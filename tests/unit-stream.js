const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const vm = require('node:vm');

function load(fetch, window = {}) {
    const sandbox = { window, fetch, TextDecoder, URL };
    vm.runInNewContext(readFileSync('src/generation.js', 'utf8'), sandbox);
    return sandbox.window.Generation.streamGeneration;
}

function stream(chunks) {
    return new Response(new ReadableStream({
        start(controller) {
            for (const chunk of chunks) controller.enqueue(Buffer.from(chunk));
            controller.close();
        }
    }), { headers: { 'content-type': 'text/event-stream' } });
}

const api = { aiMode: 'api', aiProvider: 'openai' };

// Which steps want the model to reason first is the settings module's business, so
// loading it beside the generation module is what lets a test see the room a
// thinking step is given.
function loadWithTasks(fetch) {
    const sandbox = { window: {}, fetch, TextDecoder, URL };
    vm.createContext(sandbox);
    for (const file of ['src/generation.js', 'src/modules/ai-settings.js']) {
        vm.runInContext(readFileSync(file, 'utf8'), sandbox, { filename: file });
    }
    return sandbox.window.Generation.streamGeneration;
}

test('stream keeps content alongside reasoning and handles a split multibyte character and final event', async () => {
    const bytes = Buffer.from(
        'data: {"choices":[{"delta":{"reasoning_content":"skip","content":"雪"}}]}\r\n\r\n' +
        'data:{"choices":[{"delta":{"content":" falls"},"finish_reason":"stop"}]}'
    );
    const cut = bytes.indexOf(Buffer.from('雪')) + 1;
    const generate = load(async () => stream([bytes.subarray(0, cut), bytes.subarray(cut)]));
    let output = '';
    const result = await generate('beat', token => { output += token; }, api);
    assert.equal(output, '雪 falls');
    assert.equal(result.finishReason, 'stop');
});

test('only final Gemini parts and Anthropic text blocks are emitted', async () => {
    const google = { candidates: [{ content: { parts: [{ text: 'thought', thought: true }, { text: 'Final' }, { text: ' prose' }] } }] };
    const anthropic = { content: [{ type: 'thinking', thinking: 'secret' }, { type: 'text', text: 'Final prose' }] };
    for (const [provider, data] of [['google', google], ['anthropic', anthropic]]) {
        const generate = load(async (url, request) => {
            assert.ok(!url.includes('private-key'));
            if (provider === 'google') assert.equal(request.headers['x-goog-api-key'], 'private-key');
            if (provider === 'anthropic') assert.equal(JSON.parse(request.body).system, 'system prompt');
            return Response.json(data);
        });
        let output = '';
        await generate([{ role: 'system', content: 'system prompt' }, { role: 'user', content: 'beat' }],
            token => { output += token; }, { ...api, aiProvider: provider, aiApiKey: 'private-key' });
        assert.equal(output, 'Final prose');
    }
});

test('local thinking tags may span events and never reach the prose callback', async () => {
    const chunks = ['<thi', 'nk>reasoning', '</thi', 'nk>Actual prose'];
    const response = chunks.map(content => 'data: ' + JSON.stringify({ content }) + '\n');
    const generate = load(async () => stream(response));
    let output = '';
    await generate('beat', token => { output += token; }, { aiMode: 'local' });
    assert.equal(output, 'Actual prose');
});

// A step that thinks holds room for the thinking above the answer it asked for: a
// reasoning model's thinking shares the request's output budget (Anthropic counts
// it inside max_tokens), so a step given only the answer's worth can spend all of
// it reasoning and write nothing at all.
test('a step that thinks is given room for the thinking above the answer', async () => {
    const bodies = [];
    const generate = loadWithTasks(async (url, request) => {
        bodies.push(JSON.parse(request.body));
        return Response.json({ choices: [{ message: { content: 'Prose' }, finish_reason: 'stop' }] });
    });
    const app = { aiMode: 'api', aiProvider: 'openai', aiApiKey: 'private-key', aiModel: 'gpt-6.2-sol' };
    await generate('beat', () => {}, app, { task: 'drafting', maxTokens: 1000 });
    await generate('beat', () => {}, app, { task: 'scenes', maxTokens: 1000 });
    assert.equal(bodies[0].max_tokens, 7000,
        'the chapter draft holds the scene\'s 1,000 tokens and the thinking room above them');
    assert.equal(bodies[1].max_tokens, 1000,
        'and the scene plan, asked for without thinking, holds the answer\'s room alone');
});

// What a provider is sent is the provider's business rather than each step's, so
// the settings that suit a model live in one table (see PROFILES in
// src/generation.js): an effort level rather than a temperature for the Claude 5
// line, which refuses a temperature and cannot stop thinking, and a hot
// temperature with the thinking off for DeepSeek's prose.
test('each provider is sent what its profile says for the shape of the answer', async () => {
    const bodies = [];
    const generate = loadWithTasks(async (url, request) => {
        bodies.push(JSON.parse(request.body));
        return url.includes('deepseek')
            ? Response.json({ choices: [{ message: { content: 'ok' } }] })
            : Response.json({ content: [{ type: 'text', text: 'ok' }] });
    });
    const claude = {
        aiMode: 'api', aiProvider: 'anthropic', aiApiKey: 'private-key', aiModel: 'claude-opus-5-5'
    };
    const deepseek = {
        aiMode: 'api', aiProvider: 'deepseek', aiApiKey: 'private-key', aiModel: 'deepseek-v4-pro'
    };

    await generate('beat', () => {}, claude, { task: 'writing' });
    await generate('beat', () => {}, claude, { task: 'feedback' });
    await generate('beat', () => {}, deepseek, { task: 'writing' });
    await generate('beat', () => {}, deepseek, { task: 'feedback' });
    await generate('beat', () => {}, deepseek, { task: 'scenes' });
    await generate('beat', () => {}, { ...claude, useProviderDefaults: true }, { task: 'writing' });

    assert.ok(!('temperature' in bodies[0]), 'Claude is asked at an effort level, not a temperature');
    assert.deepEqual(bodies[0].output_config, { effort: 'medium' });
    assert.ok(!('thinking' in bodies[0]), 'and its thinking is left adaptive, since it cannot be turned off');
    assert.equal(bodies[0].max_tokens, 6300, 'with room for the thinking above the answer');

    assert.deepEqual(bodies[1].output_config, { effort: 'medium' },
        'a structured answer on Claude is asked the same way');

    assert.equal(bodies[2].temperature, 1.3, 'DeepSeek prose is asked at the temperature its profile names');
    assert.equal(bodies[2].reasoning_effort, 'none', 'with its thinking off');
    assert.equal(bodies[2].max_tokens, 300, 'so it is given no thinking room');
    assert.ok(!('output_config' in bodies[2]));

    assert.ok(!('temperature' in bodies[3]), 'DeepSeek is asked for JSON with no temperature');
    assert.equal(bodies[3].reasoning_effort, 'low', 'and a little thinking');
    assert.equal(bodies[3].max_tokens, 6300, 'with room for it');

    assert.equal(bodies[4].reasoning_effort, 'none',
        'and the scene plan is asked without thinking whatever the profile would have');

    assert.ok(!('output_config' in bodies[5]), 'the writer\'s own "model defaults" sends none of it');
    assert.equal(bodies[5].max_tokens, 4096);
});

// Kimi's K3 line always thinks, so a step that asked for no thinking is given the
// least there is rather than none, and with it the room to do that thinking in --
// the answer alone would be spent on reasoning (see THINKING_FLOOR in
// src/generation.js). What its API is sent differs too: max_completion_tokens
// rather than the deprecated max_tokens, and no temperature.
test('Kimi is asked the way its API takes it, with room for the thinking it cannot stop', async () => {
    const bodies = [];
    const urls = [];
    const generate = loadWithTasks(async (url, request) => {
        urls.push(url);
        bodies.push(JSON.parse(request.body));
        return Response.json({ choices: [{ message: { content: 'Prose' }, finish_reason: 'stop' }] });
    });
    const app = { aiMode: 'api', aiProvider: 'kimi', aiApiKey: 'private-key', aiModel: 'kimi-k3.1-pro' };

    await generate('beat', () => {}, app, { task: 'writing', maxTokens: 1000 });
    await generate('beat', () => {}, app, { task: 'scenes', maxTokens: 1000 });

    assert.equal(urls[0], 'https://api.moonshot.ai/v1/chat/completions');
    assert.ok(!('temperature' in bodies[0]), 'the K3 line is not asked at a temperature');
    assert.equal(bodies[0].max_completion_tokens, 7000, 'the room is the answer plus the thinking room');
    assert.ok(!('max_tokens' in bodies[0]), 'the deprecated parameter is not sent');
    assert.equal(bodies[0].reasoning_effort, 'low', 'and the least thinking it can be asked for');

    assert.equal(bodies[1].reasoning_effort, 'low',
        'a step that asked for no thinking gets the least the provider has rather than none');
    assert.equal(bodies[1].max_completion_tokens, 7000, 'and the room to do it in');
});

// The reasoning switch is refused the same way a temperature is: a model behind the
// provider name that has moved past reasoning_effort says so, and the step has to
// run without it (see the effort retry in src/generation.js).
test('a model that refuses the reasoning switch is asked again without it', async () => {
    const bodies = [];
    const generate = loadWithTasks(async (url, request) => {
        const body = JSON.parse(request.body);
        bodies.push(body);
        if (body.reasoning_effort && bodies.length === 1) {
            return Response.json({
                error: { message: 'reasoning_effort: Extra inputs are not permitted' }
            }, { status: 400 });
        }
        return Response.json({ choices: [{ message: { content: 'Prose' }, finish_reason: 'stop' }] });
    });
    const app = { aiMode: 'api', aiProvider: 'kimi', aiApiKey: 'private-key', aiModel: 'kimi-k3.1-pro' };

    let output = '';
    await generate('beat', token => { output += token; }, app, { task: 'writing' });
    assert.equal(output, 'Prose', 'the step runs once the switch is left out');
    assert.equal(bodies.length, 2, 'the request is asked a second time');
    assert.equal(bodies[0].reasoning_effort, 'low', 'the first ask carried the switch');
    assert.ok(!('reasoning_effort' in bodies[1]), 'and the second carried none');
    assert.ok(!('max_tokens' in bodies[0]), 'the answer keeps the room it was given either way');

    await generate('beat', () => {}, app, { task: 'writing' });
    assert.equal(bodies.length, 3, 'and the model is not asked with the switch again');
    assert.ok(!('reasoning_effort' in bodies[2]), 'for the rest of the session');
});

// An older model behind the same provider name refuses the effort level rather than
// ignoring it, and the step still has to run: the request is asked again without it
// and the refusal is remembered (see noEffort in src/generation.js).
test('a model that refuses the effort level is asked again without it', async () => {
    const bodies = [];
    const generate = loadWithTasks(async (url, request) => {
        const body = JSON.parse(request.body);
        bodies.push(body);
        if (body.output_config && bodies.length === 1) {
            return Response.json({
                type: 'error',
                error: { type: 'invalid_request_error', message: 'output_config: Extra inputs are not permitted' }
            }, { status: 400 });
        }
        return Response.json({ content: [{ type: 'text', text: 'Prose' }] });
    });
    const app = {
        aiMode: 'api', aiProvider: 'anthropic', aiApiKey: 'private-key', aiModel: 'claude-opus-5-5'
    };

    let output = '';
    await generate('beat', token => { output += token; }, app, { task: 'writing' });
    assert.equal(output, 'Prose', 'the step runs once the effort level is left out');
    assert.equal(bodies.length, 2, 'the request is asked a second time');
    assert.equal(bodies[0].output_config.effort, 'medium', 'the first ask carried the effort');
    assert.ok(!('output_config' in bodies[1]), 'and the second carried none');

    await generate('beat', () => {}, app, { task: 'writing' });
    assert.equal(bodies.length, 3, 'the model is not asked with an effort level again');
    assert.ok(!('output_config' in bodies[2]), 'for the rest of the session');
});

// The temperature slider in AI Settings belongs to the writer, so a number they set
// for a feature outranks the one the provider's profile asks for.
test('a temperature the writer set for a feature outranks the provider profile', async () => {
    const bodies = [];
    const generate = loadWithTasks(async (url, request) => {
        bodies.push(JSON.parse(request.body));
        return Response.json({ choices: [{ message: { content: 'ok' } }] });
    });
    const app = {
        aiMode: 'api', aiProvider: 'deepseek', aiApiKey: 'private-key', aiModel: 'deepseek-v4-pro',
        aiTaskSettings: { writing: { provider: '', model: '', temperature: 0.5 } }
    };

    await generate('beat', () => {}, app, { task: 'writing' });
    assert.equal(bodies[0].temperature, 0.5, 'the writer\'s own number is the one sent');
    assert.equal(bodies[0].reasoning_effort, 'none', 'and the rest of the profile still applies');
});

test('empty streams and server errors fail even when a stream sends a terminal marker', async () => {
    for (const chunks of [
        ['data:[DONE]\n\n'],
        ['data:{"choices":[{"delta":{"reasoning_content":"thinking"}}]}\n\ndata:[DONE]'],
        ['data:{"choices":[{"delta":{"content":"  "}}]}\n\ndata:[DONE]']
    ]) {
        await assert.rejects(load(async () => stream(chunks))('beat', () => {}, api), /no prose/i);
    }
    await assert.rejects(load(async () => stream([
        'data:{"error":{"message":"provider error"}}\n\n'
    ]))('beat', () => {}, api), /server reported an error/);
});

// Why an answer held no prose is what the writer has to act on: a model that was
// still thinking when it stopped, one that ran into the length it was given before
// any prose came out, one that said nothing at all, and one that refused the request
// are four different problems. Which of them it was travels with the failure as well
// as in its sentence, since two of the reasons are the room the answer was given, and
// the app is the one that decides how much room that is: a caller with more to hand
// the step asks again rather than failing on the writer (see the room ladder in
// src/modules/chapter-draft.js).
test('an answer with no prose says which way it went wrong', async () => {
    const stillThinking = load(async () => stream([
        'data: ' + JSON.stringify({ content: '<think>reasoning that never ends' }) + '\n'
    ]));
    await assert.rejects(stillThinking('beat', () => {}, { aiMode: 'local' }), error => {
        assert.equal(error.reason, 'thinking', 'a model still thinking when it stopped');
        return /thinking alone/.test(error.message);
    });

    const ranOut = load(async () => stream([
        'data:{"choices":[{"delta":{"reasoning_content":"hm"},"finish_reason":"length"}]}\n\ndata:[DONE]\n\n'
    ]));
    await assert.rejects(ranOut('beat', () => {}, api), error => {
        assert.equal(error.reason, 'room', 'an answer that ran into the length it was given');
        return /ran into the length it was given/.test(error.message);
    });

    const nothing = load(async () => stream(['data:[DONE]\n\n']));
    await assert.rejects(nothing('beat', () => {}, api), error => {
        assert.equal(error.reason, 'silent', 'a model that sent nothing back');
        return /model sent nothing back/.test(error.message);
    });

    // A refusal is the model answering the request, and the app says so rather
    // than blaming the length: Anthropic reports it as stop_reason "refusal" with
    // no content at all.
    const refused = load(async () => stream([
        'event: message_start\ndata: {"type":"message_start","message":{"content":[]}}\n\n' +
        'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"refusal"}}\n\n' +
        'event: message_stop\ndata: {"type":"message_stop"}\n\n'
    ]));
    await assert.rejects(refused('beat', () => {}, { ...api, aiProvider: 'anthropic', aiApiKey: 'k' }), error => {
        assert.equal(error.reason, 'refusal', 'a model that refused the request outright');
        return /refused this request/.test(error.message);
    });

    // The shape a writer hit: Anthropic streams the thinking in blocks of its own and
    // stops at the length it was given before any text block arrives. Nothing was
    // written at all, and what ran out is the room — which the app decides and can
    // give more of, so a caller with more to hand asks again rather than the writer
    // being left with a chapter that failed.
    const spentThinking = load(async () => stream([
        'event: message_start\ndata: {"type":"message_start","message":{"content":[]}}\n\n' +
        'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"a long think"}}\n\n' +
        'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"max_tokens"}}\n\n' +
        'event: message_stop\ndata: {"type":"message_stop"}\n\n'
    ]));
    await assert.rejects(spentThinking('beat', () => {}, { ...api, aiProvider: 'anthropic', aiApiKey: 'k' }), error => {
        assert.equal(error.reason, 'room', 'a model that thought the whole answer away');
        return /ran into the length it was given/.test(error.message);
    });
});

// A provider that refuses a request writes why in a shape of its own, and the
// writer is owed those words: Anthropic nests them two deep, OpenAI one, and the
// app's own proxy puts its sentence at the top level. An object read as a string
// reads as [object Object], which is the one thing nobody can act on.
test('a refused request says what the provider said, in whatever shape it wrote it', async () => {
    const refusals = [
        [400, { type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low.' } },
            /Your credit balance is too low\. The generation request was refused \(HTTP 400\)\./],
        [400, { error: { message: 'unknown model' } }, /Unknown model\. The generation request was refused \(HTTP 400\)\./],
        [403, { error: 'key rejected by the provider' }, /Key rejected by the provider\. The API key was refused\./],
        [503, { error: 'no key here' }, /No key here\. No API key for this provider is set on the server\./],
        [429, { message: 'slow down' }, /Slow down\. The provider is rate limiting this key\./],
        [500, {}, /The provider server failed \(HTTP 500\)\./]
    ];
    for (const [status, body, expected] of refusals) {
        const generate = load(async () => Response.json(body, { status }));
        await assert.rejects(generate('beat', () => {}, api), error => {
            assert.ok(!error.message.includes('[object Object]'),
                `the refusal is readable, saw "${error.message}"`);
            assert.match(error.message, expected);
            return true;
        });
    }
});

test('a refusal with nothing readable in it still says what happened', async () => {
    const generate = load(async () => new Response('<html>Bad gateway</html>', { status: 502 }));
    await assert.rejects(generate('beat', () => {}, api), error => {
        assert.match(error.message, /^The provider server failed \(HTTP 502\)\./);
        return true;
    });
});

// A provider the app has no profile for is asked at the step's own temperature,
// and a model that has stopped taking one refuses the request rather than ignoring
// the parameter: "`temperature` is deprecated for this model." Asking again
// without it keeps the step running, and remembering the refusal keeps it from
// paying a round trip every call. (Anthropic is never sent a temperature at all
// under its profile, which is why the learning matters for the rest.)
test('a model that refuses a temperature is asked again without one, and never with it again', async () => {
    const bodies = [];
    const generate = load(async (unused, request) => {
        const body = JSON.parse(request.body);
        bodies.push(body);
        if (body.temperature !== undefined && bodies.length === 1) {
            return Response.json({
                type: 'error',
                error: { type: 'invalid_request_error', message: '`temperature` is deprecated for this model.' }
            }, { status: 400 });
        }
        return Response.json({ choices: [{ message: { content: 'Prose' } }] });
    });
    const app = {
        aiMode: 'api', aiProvider: 'openrouter', aiApiKey: 'private-key',
        aiModel: 'anthropic/claude-opus-5-5', temperature: 0.9
    };

    let output = '';
    await generate('beat', token => { output += token; }, app);
    assert.equal(output, 'Prose', 'the step runs once the temperature is left out');
    assert.equal(bodies.length, 2, 'the request is asked a second time');
    assert.equal(bodies[0].temperature, 0.9, 'the first ask carried the temperature the step asks at');
    assert.ok(!('temperature' in bodies[1]), 'and the second carried none');
    assert.equal(bodies[1].max_tokens, 6300, 'with the rest of the request unchanged');

    await generate('beat', () => {}, app);
    assert.equal(bodies.length, 3, 'the model is not asked with a temperature again');
    assert.ok(!('temperature' in bodies[2]), 'for the rest of the session');
    assert.equal(bodies[2].max_tokens, 6300, 'and the room asked for is unaffected');
});

// The hosted app sends its keyed providers through its own proxy, which passes the
// body on untouched: the refusal arrives in the same shape and is handled the same
// way, with the app's session and not the writer's key in the request.
test('a temperature refusal through the hosted proxy is answered without one', async () => {
    const requests = [];
    const generate = load(async (url, request) => {
        const sent = JSON.parse(request.body);
        requests.push({ url, sent });
        if (sent.body.temperature !== undefined) {
            return Response.json({
                type: 'error',
                error: { type: 'invalid_request_error', message: '`temperature` is deprecated for this model.' }
            }, { status: 400 });
        }
        return Response.json({ choices: [{ message: { content: 'Prose' } }] });
    }, { AISettings: { HOSTED_PROVIDERS: ['openrouter'] } });

    let output = '';
    await generate('beat', token => { output += token; }, {
        aiMode: 'api', aiProvider: 'openrouter', aiApiKey: 'private-key',
        aiModel: 'anthropic/claude-opus-5-5', temperature: 0.9, runtimeInfo: { hosted: true }
    });
    assert.equal(output, 'Prose', 'the answer comes back through the proxy');
    assert.deepEqual(requests.map(request => request.url), ['/api/ai', '/api/ai'],
        'both asks go to the app\'s own proxy');
    assert.deepEqual(requests.map(request => request.sent.provider), ['openrouter', 'openrouter'],
        'naming the provider the browser is not keyed for');
    assert.equal(requests[0].sent.body.temperature, 0.9);
    assert.ok(!('temperature' in requests[1].sent.body), 'and the second ask leaves it out');
});

test('a refusal that is not about the temperature is reported rather than asked again', async () => {
    const opening = [
        { error: { message: 'Your credit balance is too low.' },
            expected: /Your credit balance is too low\. The generation request was refused \(HTTP 400\)/ },
        { error: { message: 'temperature: Input should be less than or equal to 1' },
            expected: /Temperature: Input should be less than or equal to 1/ }
    ];
    for (const { error, expected } of opening) {
        const bodies = [];
        const generate = load(async (unused, request) => {
            bodies.push(JSON.parse(request.body));
            return Response.json({ error }, { status: 400 });
        });
        await assert.rejects(generate('beat', () => {}, {
            aiMode: 'api', aiProvider: 'anthropic', aiApiKey: 'private-key', aiModel: 'claude-sonnet-5-5'
        }), expected);
        assert.equal(bodies.length, 1, 'the request is made once');
    }
});

// Whether an answer was finished is the writer's business: a hosted proxy on its
// own clock cuts the stream, and prose saved as a finished scene is a scene that
// breaks off mid-word. The provider ending its turn ("[DONE]", Anthropic's
// "message_stop") or naming a finish reason is what says the answer is whole; a
// stream that simply stops, or one that ran into the room it was given, did not.
test('an answer that stops without its own end is reported as cut off', async () => {
    const opener = 'data:{"choices":[{"delta":{"content":"It\'s a GREAT duck. "}}]}\n\n';
    const tail = 'data:{"choices":[{"delta":{"content":"E"}}]}\n\n';

    const done = await load(async () => stream([opener, tail, 'data:[DONE]\n\n']))('beat', () => {}, api);
    assert.equal(done.finishReason, null);
    assert.equal(done.truncated, false, 'a stream that says it is done finished');
    assert.equal(done.stoppedBecause, '', 'and nothing is claimed of why it stopped');

    const stopped = await load(async () => stream([
        opener, 'data:{"choices":[{"delta":{"content":"E"},"finish_reason":"stop"}]}\n\n'
    ]))('beat', () => {}, api);
    assert.equal(stopped.finishReason, 'stop');
    assert.equal(stopped.truncated, false, 'a provider naming a finish reason says the turn ended');

    const cut = await load(async () => stream([opener, tail]))('beat', () => {}, api);
    assert.equal(cut.truncated, true, 'a stream that just stops was cut off');
    assert.equal(cut.stoppedBecause, 'stream',
        'and the writer is told it was the stream, which no setting of theirs caused');

    const ranOut = await load(async () => stream([
        opener, 'data:{"choices":[{"delta":{"content":"E"},"finish_reason":"length"}]}\n\ndata:[DONE]\n\n'
    ]))('beat', () => {}, api);
    assert.equal(ranOut.truncated, true, 'running into the room it was given is not an ending either');
    assert.equal(ranOut.stoppedBecause, 'room', 'and that is the room, which is the writer\'s to raise');

    // The stream the app's own proxy leaves behind when Vercel kills the function:
    // prose, and then nothing at all.
    const proxy = await load(async () => stream([
        'event: message_start\ndata: {"type":"message_start","message":{"content":[]}}\n\n' +
        'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"found the other side"}}\n\n'
    ]))('beat', () => {}, { aiMode: 'api', aiProvider: 'anthropic', aiApiKey: 'k' });
    assert.equal(proxy.truncated, true, 'a hosted answer cut by the proxy is not finished');
    assert.equal(proxy.stoppedBecause, 'stream', 'and it was the stream, not the room it was given');

    const wholeBody = await load(async () => Response.json({ choices: [{ message: { content: 'Prose' } }] }))('beat', () => {}, api);
    assert.equal(wholeBody.truncated, false, 'one body rather than a stream is the answer entire');

    // A local server says nothing about why it stopped, so nothing is claimed of it.
    const local = await load(async () => stream(['data: ' + JSON.stringify({ content: 'Prose' }) + '\n\n']))('beat', () => {}, { aiMode: 'local' });
    assert.equal(local.truncated, false);
    assert.equal(local.stoppedBecause, '', 'a server that says nothing gets nothing said of it');
});

// A chapter is drafted scene by scene, and every scene's request opens with the
// same head: the system prompt, the story details and the bible. Anthropic caches
// a request up to a marked block and reads that much of the next request from its
// cache, so the head of a prompt is what a built prompt marks, and the scene's own
// material is left unmarked.
test('a prompt built part by part marks the head of it as cacheable', async () => {
    const parts = [
        { role: 'system', label: 'System prompt', text: 'You write.', stable: true },
        { role: 'user', label: 'Story details', text: '\n\nSTORY DETAILS:\nGenre: crime', stable: true },
        { role: 'user', label: 'Story bible', text: '\n\nCAST:\n- Clara', stable: true },
        { role: 'user', label: 'Previous scenes', text: '\n\nPREVIOUS SCENES:\n- one' },
        { role: 'user', label: 'The chapter so far', text: '\n\nThe bell rang.' },
        { role: 'user', label: 'Scene prompt', text: '\n\nWrite the scene.' }
    ];
    let sent = null;
    const generate = load(async (url, request) => {
        sent = JSON.parse(request.body);
        return Response.json({ content: [{ type: 'text', text: 'Prose' }] });
    });
    await generate({ messages: [{ role: 'system', content: 'You write.' }, { role: 'user', content: 'x' }], parts },
        () => {}, { aiMode: 'api', aiProvider: 'anthropic', aiApiKey: 'k' });

    assert.deepEqual(sent.system, [{ type: 'text', text: 'You write.' }],
        'the system prompt goes as a block of its own, unmarked since the user parts carry the head');
    assert.equal(sent.messages.length, 1, 'and the rest is one user message of parts');
    assert.deepEqual(sent.messages[0].content.map(piece => piece.text),
        parts.slice(1).map(part => part.text), 'in the order they are sent');
    assert.deepEqual(sent.messages[0].content.map(piece => !!piece.cache_control),
        [false, true, false, false, false],
        'the cache mark sits on the last part that is the same request to request');
    assert.equal([...sent.system, ...sent.messages[0].content].map(piece => piece.text).join(''),
        'You write.' + parts.slice(1).map(part => part.text).join(''),
        'so the model is sent the same prompt as before, in pieces');

    // A prompt with no stable head marks the system prompt: the one thing every
    // request of a chapter shares.
    let plain = null;
    const bare = load(async (url, request) => {
        plain = JSON.parse(request.body);
        return Response.json({ content: [{ type: 'text', text: 'Prose' }] });
    });
    await bare({ messages: [{ role: 'system', content: 'You write.' }, { role: 'user', content: 'x' }],
        parts: [{ role: 'system', label: 'System prompt', text: 'You write.' },
            { role: 'user', label: 'Scene prompt', text: '\n\nWrite the scene.' }] },
    () => {}, { aiMode: 'api', aiProvider: 'anthropic', aiApiKey: 'k' });
    assert.deepEqual(plain.system, [{ type: 'text', text: 'You write.', cache_control: { type: 'ephemeral' } }]);
    assert.equal(plain.messages[0].content.some(piece => piece.cache_control), false);

    // A prompt handed over as a plain messages array (a summary, a workshop
    // message) is sent exactly as it was before there was any of this.
    let array = null;
    const asMessages = load(async (url, request) => {
        array = JSON.parse(request.body);
        return Response.json({ content: [{ type: 'text', text: 'Prose' }] });
    });
    await asMessages([{ role: 'system', content: 'Summarize.' }, { role: 'user', content: 'The text.' }],
        () => {}, { aiMode: 'api', aiProvider: 'anthropic', aiApiKey: 'k' });
    assert.equal(array.system, 'Summarize.', 'the system stays one string');
    assert.deepEqual(array.messages, [{ role: 'user', content: 'The text.' }]);
});

test('cancellation reaches fetch and stops delivery of prose', async () => {
    const controller = new AbortController();
    const generate = load(async (_, request) => {
        assert.equal(request.signal, controller.signal);
        controller.abort();
        return stream(['data:{"choices":[{"delta":{"content":"Late"}}]}']);
    });
    await assert.rejects(generate('beat', () => assert.fail('Cancelled callback'), api,
        { signal: controller.signal }), { name: 'AbortError' });
});
