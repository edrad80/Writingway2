const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const vm = require('node:vm');

function load(fetch) {
    const sandbox = { window: {}, fetch, TextDecoder, URL };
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
