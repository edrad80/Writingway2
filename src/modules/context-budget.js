// Context budget: how big a prompt is, part by part, and what to give up when it
// will not fit.
//
// Every prompt the app builds carries a `blocks` list: the parts of the prompt in
// the order they are sent, each with the name the preview shows it by. This module
// turns that list into the numbers the writer reads (words, and an estimate of
// tokens) and splits the parts into the request and the reference material, so the
// reference material can be given up when a prompt is over the budget.
(function () {
    // Four characters make a token in English prose. Every model counts tokens a
    // little differently, so this is only ever an estimate, and it is used to warn
    // about a prompt that is getting large rather than to enforce a hard limit.
    const CHARS_PER_TOKEN = 4;

    // What a prompt may run to before the app says so. 6,000 tokens leaves room
    // for a long scene, the story details and a page of context on an 8k model,
    // and is well under what the larger models take. The writer can change it.
    const DEFAULT_BUDGET = 6000;

    // Context is given up in this order when a prompt is over its budget. What the
    // writer typed in the beat, the scene they are writing, the story details and
    // the prose prompt are never touched: they are the request, not the references.
    const TRIM_ORDER = ['Previous scenes', 'Compendium references', 'The chapter so far'];

    const countWords = value => {
        const text = String(value === undefined || value === null ? '' : value).trim();
        return text ? text.split(/\s+/).length : 0;
    };

    /**
     * What a piece of the prompt is worth in tokens, near enough to size a prompt.
     * @param {string} value
     * @returns {number}
     */
    function estimateTokens(value) {
        return Math.ceil(String(value === undefined || value === null ? '' : value).length / CHARS_PER_TOKEN);
    }

    // `≈8,400 tokens`, as the app says it.
    const tokens = value => {
        const count = Number(value || 0);
        return `≈${count.toLocaleString('en-US')} ${count === 1 ? 'token' : 'tokens'}`;
    };
    const words = value => {
        const count = Number(value || 0);
        return `${count.toLocaleString('en-US')} ${count === 1 ? 'word' : 'words'}`;
    };

    // One block as the report holds it: what it is called, how big it is, and
    // whether it is still being sent.
    function readBlock(block) {
        const text = String((block && block.text) || '');
        return {
            label: (block && block.label) || 'Prompt',
            role: (block && block.role) || 'user',
            trimmable: !!(block && block.trimmable),
            included: !(block && block.included === false),
            characters: text.length,
            words: countWords(text),
            tokens: estimateTokens(text),
            share: 0
        };
    }

    // Where a part sits in the trim order; a part that is not in it keeps its
    // place in the prompt.
    const trimRank = label => {
        const index = TRIM_ORDER.indexOf(label);
        return index === -1 ? TRIM_ORDER.length : index;
    };

    /**
     * How big a prompt is, part by part, against the budget.
     * @param {Object[]} blocks - From buildPrompt: { label, role, text, trimmable }
     * @param {number} [budget] - The tokens to stay under
     * @returns {Object} - { limit, rawTokens, tokens, words, fits, trimmed, blocks,
     *  dropped, trimOrder }. rawTokens is the whole prompt, tokens what is sent,
     *  and dropped names what was given up, in the trim order.
     */
    function report(blocks, budget = DEFAULT_BUDGET) {
        const limit = Number(budget) > 0 ? Number(budget) : DEFAULT_BUDGET;
        const list = (blocks || []).map(readBlock);
        // A part that was left out still counts towards what the prompt would have
        // been, so the writer can see how much giving it up bought.
        const rawTokens = list.reduce((total, block) => total + block.tokens, 0);
        for (const block of list) block.share = rawTokens ? block.tokens / rawTokens : 0;
        const sent = list.filter(block => block.included);
        const sentTokens = sent.reduce((total, block) => total + block.tokens, 0);
        return {
            limit,
            rawTokens,
            tokens: sentTokens,
            words: sent.reduce((total, block) => total + block.words, 0),
            fits: sentTokens <= limit,
            trimmed: sentTokens < rawTokens,
            trimOrder: TRIM_ORDER.slice(),
            blocks: list,
            dropped: list.filter(block => !block.included)
                .sort((a, b) => trimRank(a.label) - trimRank(b.label))
                .map(block => block.label)
        };
    }

    /**
     * The blocks to send when a prompt is over its budget: reference material is
     * given up in TRIM_ORDER until it fits, and nothing else is touched.
     * @param {Object[]} blocks
     * @param {number} [budget]
     * @returns {{ blocks: Object[], report: Object }} - The blocks with the parts
     *  given up marked, and the report for them
     */
    function fit(blocks, budget = DEFAULT_BUDGET) {
        const list = (blocks || []).map(block => ({ ...block }));
        let current = report(list, budget);
        for (const label of TRIM_ORDER) {
            if (current.tokens <= current.limit) break;
            for (const block of list) {
                if (block.trimmable && block.label === label) block.included = false;
            }
            current = report(list, current.limit);
        }
        // The blocks are handed back saying whether they are sent, so a consumer can
        // send them without asking the report which parts were given up.
        current.blocks.forEach((block, index) => { list[index].included = block.included; });
        return { blocks: list, report: current };
    }

    /**
     * The size of a prompt as one line: "≈8,400 tokens · 7,100 words".
     * @param {Object} numbers - From report()
     * @returns {string}
     */
    function summaryText(numbers) {
        const parts = [tokens(numbers.tokens), words(numbers.words)];
        if (!numbers.fits) parts.push(`over the ${numbers.limit.toLocaleString('en-US')}-token budget`);
        else if (numbers.trimmed) parts.push(`within the ${numbers.limit.toLocaleString('en-US')}-token budget`);
        return parts.join(' · ');
    }

    // What the parts were that had to be given up: "Previous scenes and compendium
    // references", for the line that says what the trim cost.
    function droppedText(numbers) {
        const dropped = (numbers && numbers.dropped) || [];
        if (!dropped.length) return '';
        const names = dropped.map(label => label.toLowerCase());
        const last = names.pop();
        return names.length ? `${names.join(', ')} and ${last}` : last;
    }

    const ContextBudget = {
        CHARS_PER_TOKEN,
        DEFAULT_BUDGET,
        TRIM_ORDER,
        estimateTokens,
        report,
        fit,
        summaryText,
        droppedText,
        tokens,
        words
    };

    window.ContextBudget = ContextBudget;

    // Expose test helpers
    window.__test = window.__test || {};
    window.__test.ContextBudget = ContextBudget;
})();
