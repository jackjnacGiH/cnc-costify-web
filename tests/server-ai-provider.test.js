const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const routing = require('../lib/aiProviderRouting');

const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

function section(startMarker, endMarker) {
    const start = server.indexOf(startMarker);
    assert.notEqual(start, -1, `missing start marker: ${startMarker}`);
    const end = server.indexOf(endMarker, start + startMarker.length);
    assert.notEqual(end, -1, `missing end marker: ${endMarker}`);
    return server.slice(start, end);
}

function providerContext({keys = ['key-one', 'key-two'], config, axiosPost, env = {}}) {
    const routes = new Map();
    const logs = [];
    const context = vm.createContext({
        ...routing,
        AI_CONFIG: config || {
            gemini: {api_keys: keys},
            openrouter: {api_key: 'openrouter-key'},
        },
        AI_PROVIDER_FROM_ENV: '',
        process: {env},
        maskKey: value => value ? 'test...mask' : '',
        console: {log: (...args) => logs.push(args.join(' ')), warn: (...args) => logs.push(args.join(' ')), error: (...args) => logs.push(args.join(' '))},
        axios: {post: axiosPost, get: async url => {
            assert.equal(url, 'https://api.frankfurter.app/latest?from=USD&to=THB');
            return {data: {rates: {THB: 35}}};
        }},
        app: {post: (url, handler) => routes.set(url, handler)},
        _checkChatRateLimit: () => false,
        buildSystemPrompt: () => 'CNC assistant test system',
        detectMaterialDensity: () => [],
    });
    const source = section('let _geminiKeyIndex = 0;', '// ── V5.9: Shared AI provider keys');
    vm.runInContext(`${source}\nthis.callGeminiWithRotation=callGeminiWithRotation;this.callOpenRouterForAnalysis=callOpenRouterForAnalysis;this.callOpenAIForAnalysis=callOpenAIForAnalysis;`, context);
    vm.runInContext(section('async function callOpenRouterForAnalysisWithKey', '// Azure Speech envs'), context);
    vm.runInContext(section('// ── AI cost calculation:', '// ── Multi-key rotation state'), context);
    vm.runInContext(section("app.post('/api/aey-analyze'", '// --- Chat rate limiter'), context);
    vm.runInContext(section("app.post('/api/chat'", '// ─── Feedback API'), context);
    context.request = async (route, body) => {
        const response = {statusCode: 200, data: null, status(code) { this.statusCode = code; return this; }, json(data) { this.data = data; return this; }};
        await routes.get(route)({body}, response);
        return response;
    };
    context.logs = logs;
    return context;
}

function providerError(status, message) {
    const error = new Error(message);
    error.response = {status, data: {error: {message}}};
    return error;
}

for (const scenario of [
    {name: 'HTTP 429', status: 429, message: 'quota exceeded'},
    {name: 'HTTP 401', status: 401, message: 'unauthorized API key'},
    {name: 'API-key-specific HTTP 400', status: 400, message: 'API_KEY_INVALID: API key not valid'},
]) {
    test(`Gemini rotation advances to the next key after ${scenario.name}`, async () => {
        const calls = [];
        const context = providerContext({axiosPost: async url => {
            calls.push(url);
            if (url.includes('key=key-one')) throw providerError(scenario.status, scenario.message);
            return {data: {candidates: [{finishReason: 'STOP'}]}};
        }});

        const result = await context.callGeminiWithRotation({}, 'gemini-2.5-flash');

        assert.equal(result._keyIndex, 2);
        assert.equal(calls.length, 2);
        assert.match(calls[0], /key=key-one/);
        assert.match(calls[1], /key=key-two/);
    });
}

test('Gemini rotation fails fast for malformed HTTP 400 payloads', async () => {
    const calls = [];
    const malformed = providerError(400, 'Invalid JSON payload: unknown field responseSchema');
    const context = providerContext({axiosPost: async url => {
        calls.push(url);
        throw malformed;
    }});

    await assert.rejects(
        context.callGeminiWithRotation({}, 'gemini-2.5-flash'),
        error => error === malformed,
    );
    assert.equal(calls.length, 1);
    assert.match(calls[0], /key=key-one/);
});

for (const scenario of [
    {raw: 'stop', expected: 'STOP'},
    {raw: 'length', expected: 'MAX_TOKENS'},
]) {
    test(`OpenRouter maps finish_reason=${scenario.raw} to ${scenario.expected}`, async () => {
        const context = providerContext({axiosPost: async url => {
            assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions');
            return {
                data: {
                    choices: [{finish_reason: scenario.raw, message: {content: '{"rows":[]}'}}],
                    usage: {prompt_tokens: 10, completion_tokens: 2},
                },
            };
        }});

        const result = await context.callOpenRouterForAnalysis(
            {contents: [{parts: [{text: 'return JSON'}]}]},
            'test/model',
        );

        assert.equal(result.candidates[0].finishReason, scenario.expected);
        assert.equal(result.candidates[0].content.parts[0].text, '{"rows":[]}');
    });
}

function configured(provider) {
    return {
        provider,
        gemini: {api_keys: ['key-one', 'key-two'], model: 'gemini-selected'},
        openrouter: {api_key: 'router-test-key', model: 'router/selected'},
        openai: {api_key: 'openai-test-key', model: 'gpt-selected'},
    };
}

function responseFor(url, finishReason = 'stop') {
    return url.includes('googleapis.com')
        ? {data: {candidates: [{finishReason: 'STOP', content: {parts: [{text: '{"rows":[]}'}]}}], usageMetadata: {promptTokenCount: 15, candidatesTokenCount: 7}}}
        : {data: {choices: [{finish_reason: finishReason, message: {content: '{"rows":[]}'}}], usage: {prompt_tokens: 15, completion_tokens: 7}}};
}

for (const selected of ['gemini', 'openrouter', 'openai', 'gpt', ' GPT ']) {
    test(`analysis uses only Settings provider ${selected} and its exact model`, async () => {
        const calls = [];
        const config = configured(selected);
        const expected = routing.normalizeProvider(selected);
        const context = providerContext({config, axiosPost: async (url, body, options) => {
            calls.push({url, body, options});
            return responseFor(url);
        }});
        const result = await context.request('/api/aey-analyze', {contents: [{parts: [{text: 'JSON drawing'}]}]});
        assert.equal(result.statusCode, 200);
        assert.equal(calls.length, 1);
        assert.equal(result.data._provider, expected);
        assert.equal(result.data._model, config[expected].model);
        assert.equal(result.data._tokensIn, 15);
        assert.equal(result.data._tokensOut, 7);
        assert.ok(result.data._costThb > 0);
        assert.equal(result.data._costSource, 'estimated');
        assert.equal(result.data._keyMasked, 'test...mask');
        if (expected === 'gemini') assert.match(calls[0].url, /googleapis\.com.*gemini-selected/);
        else {
            assert.ok(calls[0].url.startsWith(expected === 'openai' ? 'https://api.openai.com/' : 'https://openrouter.ai/'));
            assert.equal(calls[0].body.model, config[expected].model);
        }
    });
}

for (const transportCode of ['ECONNABORTED', 'ETIMEDOUT']) {
    test(`Gemini analysis ${transportCode} has a bounded 180-second timeout and never retries or switches providers`, async () => {
        const calls=[];
        const config=configured('gemini');config.gemini.model='gemini-3.5-flash';
        const context=providerContext({config,axiosPost:async(url,body,options)=>{
            calls.push({url,body,options});
            throw Object.assign(new Error('Provider request timed out fake-confidential-placeholder'),{code:transportCode});
        }});
        const result=await context.request('/api/aey-analyze',{generationConfig:{responseMimeType:'application/json'}});
        assert.equal(result.statusCode,502);assert.equal(calls.length,1);
        assert.equal(calls[0].options.timeout,180000);
        assert.match(calls[0].url,/googleapis\.com.*gemini-3\.5-flash/);
        assert.match(result.data.error,/timed out/);
        assert.doesNotMatch(JSON.stringify(result.data),/fake-confidential-placeholder/);
    });
}

for (const scenario of [
    {model:'gemini-3.5-flash',expected:{thinkingLevel:'low'}},
    {model:'gemini-3-flash-preview',expected:{thinkingLevel:'low'}},
    {model:'gemini-2.5-flash',expected:{thinkingBudget:1024}},
    {model:'gemini-2.5-flash-lite',expected:{thinkingBudget:1024}},
    {model:'gemini-2.5-pro',expected:{thinkingBudget:1024}},
    {model:'gemini-3.1-flash-lite-image',expected:undefined},
    {model:'gemini-2.0-flash',expected:undefined},
]) {
    test(`Gemini analysis defaults use only supported thinking controls for ${scenario.model}`,async()=>{
        let actual;
        const config=configured('gemini');config.gemini.model=scenario.model;
        const context=providerContext({config,axiosPost:async(url,body)=>{actual=body;return responseFor(url);}});
        const payload={generationConfig:{responseMimeType:'application/json',responseSchema:{type:'OBJECT'}}};
        const result=await context.request('/api/aey-analyze',payload);
        assert.equal(result.statusCode,200);
        assert.equal(JSON.stringify(actual.generationConfig.thinkingConfig),JSON.stringify(scenario.expected));
        assert.equal(actual.generationConfig.responseMimeType,'application/json');
        assert.strictEqual(actual.generationConfig.responseSchema,payload.generationConfig.responseSchema);
        assert.equal(payload.generationConfig.thinkingConfig,undefined);
    });
}

test('Gemini analysis preserves explicit Assembly thinking controls without adding a second control',async()=>{
    let actual;
    const config=configured('gemini');config.gemini.model='gemini-3.5-flash';
    const context=providerContext({config,axiosPost:async(url,body)=>{actual=body;return responseFor(url);}});
    const thinkingConfig={thinkingBudget:0,includeThoughts:false};
    await context.request('/api/aey-analyze',{generationConfig:{responseMimeType:'application/json',thinkingConfig}});
    assert.strictEqual(actual.generationConfig.thinkingConfig,thinkingConfig);
    assert.equal(actual.generationConfig.thinkingConfig.thinkingLevel,undefined);
});

test('Gemini chat keeps its 20-second timeout and does not receive analysis thinking defaults',async()=>{
    let actual,timeout;
    const config=configured('gemini');config.gemini.model='gemini-3.5-flash';
    const context=providerContext({config,axiosPost:async(url,body,options)=>{actual=body;timeout=options.timeout;return responseFor(url);}});
    const result=await context.request('/api/chat',{domain:'general',messages:[{role:'user',content:'Test message'}]});
    assert.equal(result.statusCode,200);assert.equal(timeout,20000);
    assert.equal(actual.generationConfig?.thinkingConfig,undefined);
});

for (const provider of ['gemini', 'openrouter', 'openai']) {
    test(`missing selected ${provider} key fails without calling other saved providers`, async () => {
        const config = configured(provider);
        config[provider].api_key = '';
        if (provider === 'gemini') config.gemini.api_keys = [];
        let calls = 0;
        const context = providerContext({config, env: {GOOGLE_API_KEY: 'stale-env-key', OPENAI_API_KEY: 'stale-env-key', OPENROUTER_API_KEY: 'stale-env-key'}, axiosPost: async () => { calls++; throw new Error('must not call'); }});
        const result = await context.request('/api/aey-analyze', {});
        assert.equal(result.statusCode, 400);
        assert.equal(result.data.code, 'NO_SELECTED_PROVIDER_KEY');
        assert.match(result.data.error, new RegExp(provider));
        assert.equal(calls, 0);
    });

    for (const status of [400, 401, 429, 503]) {
        test(`${provider} HTTP ${status} never switches to another paid provider and does not leak errors`, async () => {
            const urls = [];
            const context = providerContext({config: configured(provider), axiosPost: async url => {
                urls.push(url);
                throw providerError(status, 'API_KEY_INVALID secret-echo-test-private confidential-drawing');
            }});
            const result = await context.request('/api/aey-analyze', {});
            assert.equal(result.statusCode, 502);
            assert.ok(urls.length > 0);
            const domain = provider === 'gemini' ? 'googleapis.com' : provider === 'openai' ? 'api.openai.com' : 'openrouter.ai';
            assert.ok(urls.every(url => url.includes(domain)));
            assert.doesNotMatch(JSON.stringify(result.data) + context.logs.join('\n'), /secret-echo-test-private|confidential-drawing/);
            assert.match(result.data.friendly, /No automatic provider fallback/);
        });
    }
}

test('OpenAI-only analysis retains whole PDFs, batch identifiers/images, schema, usage and truncated finish state', async () => {
    const payload = {
        systemInstruction: {parts: [{text: 'IMMUTABLE source row IDs; use STEP qty'}]},
        contents: [{parts: [
            {text: 'batchId=batch-001; rowId=row-22; candidateId=step-8'},
            {inlineData: {mimeType: 'application/pdf', data: 'JVBERi0xLjQ='}},
            {text: 'sourcePdfId=file-b; page=2'},
            {inlineData: {mimeType: 'image/png', data: 'cG5n'}},
        ]}, {role: 'model', parts: [{text: 'previous JSON extraction'}]}, {parts: [{text: 'Preserve associations'}]}],
        generationConfig: {maxOutputTokens: 8192, responseSchema: {type: 'OBJECT', properties: {rows: {type: 'ARRAY'}}}},
    };
    const original = JSON.stringify(payload);
    const context = providerContext({config: {provider: 'openai', openai: {api_key: 'openai-test-key', model: 'gpt-selected'}}, axiosPost: async (url, body) => {
        assert.equal(url, 'https://api.openai.com/v1/chat/completions');
        assert.equal(body.max_completion_tokens, 8192);
        const parts = body.messages.flatMap(message => Array.isArray(message.content) ? message.content : []);
        assert.equal(parts.filter(p => p.type === 'file').length, 1);
        assert.equal(parts.find(p => p.type === 'file').file.file_data, 'data:application/pdf;base64,JVBERi0xLjQ=');
        assert.equal(parts.find(p => p.type === 'image_url').image_url.url, 'data:image/png;base64,cG5n');
        assert.match(JSON.stringify(body.messages), /row-22/);
        assert.match(JSON.stringify(body.messages), /step-8/);
        assert.match(JSON.stringify(body.messages), /sourcePdfId=file-b; page=2/);
        assert.match(JSON.stringify(body.messages), /response schema/);
        assert.ok(body.messages.some(m => m.role === 'assistant'));
        return responseFor(url, 'length');
    }});
    const result = await context.request('/api/aey-analyze', payload);
    assert.equal(result.statusCode, 200);
    assert.equal(result.data.candidates[0].finishReason, 'MAX_TOKENS');
    assert.equal(JSON.stringify(payload), original, 'provider adaptation must not mutate immutable pairing payload');
});

test('Gemini key rotation keeps the request snapshot when Settings changes during the first call', async () => {
    const config = configured('gemini');
    const calls = [];
    const context = providerContext({config, axiosPost: async url => {
        calls.push(url);
        if (calls.length === 1) {
            config.provider = 'openai';
            config.gemini.api_keys = ['replacement-key'];
            config.gemini.model = 'replacement-model';
            throw providerError(429, 'quota exhausted');
        }
        return responseFor(url);
    }});
    const result = await context.request('/api/aey-analyze', {});
    assert.equal(result.statusCode, 200);
    assert.equal(result.data._provider, 'gemini');
    assert.equal(result.data._model, 'gemini-selected');
    assert.match(calls[1], /gemini-selected.*key=key-two/);
    assert.doesNotMatch(calls.join(' '), /replacement/);
});

test('OpenRouter cost uses provider-reported USD converted to THB', async () => {
    const context = providerContext({config: configured('openrouter'), axiosPost: async url => {
        const result = responseFor(url);
        result.data.usage.cost = 0.125;
        return result;
    }});
    const result = await context.request('/api/aey-analyze', {});
    assert.equal(result.data._costThb, 4.375);
    assert.equal(result.data._costSource, 'provider');
});

test('null provider cost is unavailable, not a falsely free request', async () => {
    const context = providerContext({config: configured('openai'), axiosPost: async url => {
        const result = responseFor(url);
        result.data.usage.cost = null;
        return result;
    }});
    const result = await context.request('/api/aey-analyze', {});
    assert.equal(result.data._costSource, 'estimated');
    assert.ok(result.data._costThb > 0);
    assert.equal(result.data._pricingKnown, false);
});

test('explicit OpenRouter key helper cannot temporarily replace another request config', async () => {
    const config = configured('openrouter');
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    const context = providerContext({config, axiosPost: async (url, body, options) => {
        assert.equal(options.headers.Authorization, 'Bearer explicit-test-key');
        assert.equal(config.openrouter.api_key, 'router-test-key');
        await pending;
        return responseFor(url);
    }});
    const request = context.callOpenRouterForAnalysisWithKey({}, 'router/selected', 'explicit-test-key');
    assert.equal(config.openrouter.api_key, 'router-test-key');
    config.openrouter.api_key = 'newly-saved-test-key';
    release();
    await request;
    assert.equal(config.openrouter.api_key, 'newly-saved-test-key');
});

for (const raw of ['stop', 'length', 'content_filter', undefined]) {
    test(`native OpenAI preserves finish reason ${String(raw)}`, async () => {
        const context = providerContext({config: configured('openai'), axiosPost: async url => {
            const result = responseFor(url);
            result.data.choices[0].finish_reason = raw;
            return result;
        }});
        const result = await context.request('/api/aey-analyze', {});
        assert.equal(result.data.candidates[0].finishReason, routing.normalizeFinishReason(raw, 'openai'));
    });
}

test('legacy unset provider selects once and does not cross providers on an error', async () => {
    const config = configured(undefined);
    let calls = 0;
    const context = providerContext({config, axiosPost: async url => {
        calls++;
        assert.match(url, /googleapis\.com/);
        throw providerError(429, 'limit');
    }});
    const result = await context.request('/api/aey-analyze', {});
    assert.equal(result.statusCode, 502);
    assert.equal(calls, 2);
});

test('OpenRouter timeout reports a safe timeout without exposing request headers', async () => {
    const context = providerContext({config: configured('openrouter'), axiosPost: async () => {
        throw Object.assign(new Error('timeout Bearer confidential-key-placeholder'), {code: 'ECONNABORTED'});
    }});
    const result = await context.request('/api/aey-analyze', {});
    assert.match(result.data.error, /timed out/);
    assert.doesNotMatch(JSON.stringify(result.data) + context.logs.join(''), /confidential-key-placeholder/);
});

for (const scenario of [
    {status: 400, message: 'API_KEY_INVALID private-credential-echo', kind: 'auth'},
    {status: 400, message: 'Invalid JSON payload private-drawing-echo', kind: 'invalid_request', upstream: 'INVALID_ARGUMENT'},
    {status: 401, message: 'private-credential-echo', kind: 'auth', upstream: 'UNAUTHENTICATED'},
    {status: 403, message: 'private-credential-echo', kind: 'auth', upstream: 'PERMISSION_DENIED'},
    {status: 404, message: 'private-model-path-echo', kind: 'model_not_found', upstream: 'NOT_FOUND'},
    {status: 429, message: 'private-project-echo', kind: 'quota', upstream: 'RESOURCE_EXHAUSTED'},
    {status: 503, message: 'private-project-echo', kind: 'unavailable', upstream: 'UNAVAILABLE'},
    {status: 504, message: 'private-project-echo', kind: 'timeout', upstream: 'DEADLINE_EXCEEDED'},
]) {
    test(`Gemini HTTP ${scenario.status} reports safe ${scenario.kind} diagnostics without switching provider`, async () => {
        const config = configured('gemini'); config.gemini.api_keys = ['key-one'];
        let requests = 0;
        const context = providerContext({config, axiosPost: async () => {
            requests++;
            const error = providerError(scenario.status, scenario.message);
            error.response.data.error.status = scenario.upstream || 'private-upstream-status-echo';
            throw error;
        }});
        const result = await context.request('/api/aey-analyze', {});
        assert.equal(result.statusCode, 502);
        assert.equal(requests, 1);
        assert.equal(result.data.code, 'AI_PROVIDER_ERROR');
        assert.equal(result.data.failureKind, scenario.kind);
        assert.equal(result.data.provider, 'gemini');
        assert.equal(result.data.upstreamStatus, scenario.status);
        assert.equal(result.data.upstreamErrorStatus, scenario.upstream);
        assert.doesNotMatch(JSON.stringify(result.data) + context.logs.join('\n'), /private-|key-one/);
    });
}

for (const transportCode of ['ENOTFOUND', 'EAI_AGAIN', 'ECONNRESET', 'CERT_HAS_EXPIRED', 'SELF_SIGNED_CERT_IN_CHAIN']) {
    test(`AI ${transportCode} is a safe connection warning rather than a material warning`, async () => {
        const config = configured('gemini'); config.gemini.api_keys = ['key-one'];
        const context = providerContext({config, axiosPost: async () => {
            throw Object.assign(new Error('private-network-url-and-key-echo'), {code: transportCode});
        }});
        const result = await context.request('/api/aey-analyze', {});
        assert.equal(result.data.failureKind, 'network');
        assert.match(result.data.friendly, /connection/);
        assert.doesNotMatch(JSON.stringify(result.data) + context.logs.join('\n'), /private-network/);
    });
}

test('exhausted Gemini credentials preserve the final auth cause, not an invented quota error', async () => {
    const context = providerContext({config: configured('gemini'), axiosPost: async () => {
        throw providerError(403, 'private-credential-echo');
    }});
    const result = await context.request('/api/aey-analyze', {});
    assert.equal(result.data.failureKind, 'auth');
    assert.equal(result.data.upstreamStatus, 403);
    assert.doesNotMatch(result.data.friendly, /quota exhausted/);
});

test('unknown provider diagnostic values are omitted rather than reflected', () => {
    const error = providerError(418, 'private-provider-message');
    error.response.data.error.status = 'private-upstream-status';
    const result = routing.safeProviderFailure(error, 'private-provider-name');
    assert.equal(result.failureKind, 'unknown');
    assert.equal(result.provider, 'AI');
    assert.equal(result.upstreamErrorStatus, undefined);
    assert.doesNotMatch(JSON.stringify(result), /private-/);
});

for (const provider of ['gemini', 'openrouter', 'openai', 'gpt']) {
    test(`chat uses configured ${provider} despite stale client provider`, async () => {
        const urls = [];
        const context = providerContext({config: configured(provider), axiosPost: async url => {
            urls.push(url);
            return responseFor(url);
        }});
        const result = await context.request('/api/chat', {provider: 'stale-provider', messages: [{role: 'user', content: 'explain CNC'}]});
        assert.equal(result.statusCode, 200);
        assert.equal(result.data.provider, routing.normalizeProvider(provider));
        assert.equal(urls.length, 1);
    });
}

test('legacy unspecified config can use OpenAI-only but never retries a different configured provider', async () => {
    const config = {openai: {api_key: 'openai-test-key', model: 'gpt-selected'}};
    const context = providerContext({config, axiosPost: async url => responseFor(url)});
    const result = await context.request('/api/aey-analyze', {});
    assert.equal(result.statusCode, 200);
    assert.equal(result.data._provider, 'openai');
});

test('provider snapshots normalize aliases, isolate mutable keys and reject unknown selection', () => {
    const config = configured('gpt');
    const snapshot = routing.createProviderSnapshot(config);
    config.openai.api_key = 'different-test-key';
    assert.equal(snapshot.provider, 'openai');
    assert.equal(snapshot.keys[0], 'openai-test-key');
    assert.ok(Object.isFrozen(snapshot));
    assert.ok(Object.isFrozen(snapshot.keys));
    assert.throws(() => routing.createProviderSnapshot(configured('unknown')), {code: 'UNSUPPORTED_PROVIDER'});
    assert.deepEqual(routing.configuredKeys({gemini: {api_keys: []}}, 'gemini', {GOOGLE_API_KEY: 'old-key'}), []);
    assert.deepEqual(routing.configuredKeys({gemini: {api_keys: [' one ', 'one', '', null, 'two']}}, 'gemini'), ['one', 'two']);
});

const mainHtml = fs.readFileSync(path.join(__dirname, '..', 'CNC_Costify_AI_V6.html'), 'utf8');
const pdfHtml = fs.readFileSync(path.join(__dirname, '..', 'PDF_JPG_Costify.html'), 'utf8');
function htmlSection(source, start, end) {
    const from = source.indexOf(start), to = source.indexOf(end, from + start.length);
    assert.ok(from >= 0 && to > from, `missing source section ${start}`);
    return source.slice(from, to);
}

test('Settings exposes exactly one provider selector in the existing modal, and desktop chat uses the same-origin router', () => {
    assert.equal([...mainHtml.matchAll(/id="aiProviderSelect"/g)].length, 1);
    const modal = htmlSection(mainHtml, '<div id="apiConfigModal"', '<!-- V5.5: Custom Input Modal');
    const selector = modal.match(/<select id="aiProviderSelect"[^>]*>([\s\S]*?)<\/select>/)?.[0];
    assert.ok(selector);
    assert.doesNotMatch(selector, /hidden/);
    for (const provider of ['gemini', 'openrouter', 'openai']) assert.match(selector, new RegExp(`value="${provider}"`));
    assert.match(mainHtml, /fetch\('\/api\/chat',/);
    assert.doesNotMatch(mainHtml, /getBackendBaseUrl\(\)\}\/api\/chat/);
    assert.doesNotMatch(mainHtml, /OpenRouter Fallback|ทำงานเป็น fallback ลำดับ 3/);
    assert.match(mainHtml, /aiSelectedProviderHint: "Uses only your selected provider/);
});

function settingsHarness(config, { failLoad = false } = {}) {
    const elements = new Map(), saved = [], events = [], store = new Map();
    const element = name => {
        if (!elements.has(name)) elements.set(name, {
            value: '', textContent: '', placeholder: '', disabled: false, checked: false,
            dataset: {}, options: [], classList: {add() {}, remove() {}},
            appendChild(option) {this.options.push(option);},
        });
        return elements.get(name);
    };
    const names = ['saveCfgBtn', 'cfgStatus', 'cfgGeminiKeys', 'cfgOpenrouterKey', 'cfgOpenaiKey', 'cfgModal',
        'providerSelect', 'cfgGeminiModel', 'cfgOpenrouterModel', 'cfgOpenaiModel', 'geminiKeyCountBadge',
        'geminiKeyCurrentBadge', 'aiModeProxy'];
    const fields = Object.fromEntries(names.map(name => [name, element(name)]));
    const context = vm.createContext({
        ...fields, currentLang: 'en',
        document: {getElementById: element, createElement: () => ({value: '', textContent: ''})},
        refreshAIModeState: async () => {},
        window: {dispatchEvent: event => events.push(event.type)}, Event: class { constructor(type) {this.type = type;} },
        localStorage: {setItem: (key, value) => store.set(key, value)},
        setTimeout() {},
        fetch: async (url, options) => {
            assert.equal(url, '/api/config/ai');
            if (options?.method === 'POST') {
                saved.push(JSON.parse(options.body));
                return {ok: true, json: async () => config};
            }
            return {ok: !failLoad, json: async () => config};
        },
    });
    vm.runInContext(htmlSection(mainHtml, 'let aiConfigLoadVersion = 0;', 'async function loadGeminiModels()')
        + ';this.openConfig=openConfig;this.saveConfig=saveConfig;', context);
    return {context, element, saved, events, store};
}

const tick = () => new Promise(resolve => setImmediate(resolve));
for (const provider of ['openai', 'openrouter', 'gpt']) {
    test(`Settings preserves saved ${provider} provider and custom model without resending masked keys`, async () => {
        const config = {ok: true, provider, gemini: {model: 'gemini-test', key_count: 0, keys_masked: []},
            openrouter: {model: 'custom/vendor-model', key_masked: 'test...mask'},
            openai: {model: 'custom-native-model', key_masked: 'test...mask'}};
        const h = settingsHarness(config);
        h.context.openConfig(); await tick();
        assert.equal(h.element('providerSelect').value, provider === 'gpt' ? 'openai' : provider);
        assert.equal(h.element('cfgOpenrouterModel').value, 'custom/vendor-model');
        assert.equal(h.element('cfgOpenaiModel').value, 'custom-native-model');
        assert.equal(h.element('saveCfgBtn').disabled, false);
        await h.context.saveConfig();
        assert.equal(h.saved.length, 1);
        assert.equal(h.saved[0].provider, provider === 'gpt' ? 'openai' : provider);
        assert.equal(h.saved[0].openaiModel, 'custom-native-model');
        assert.equal(h.saved[0].openrouterModel, 'custom/vendor-model');
        assert.equal(h.saved[0].openaiApiKey, undefined);
        assert.equal(h.saved[0].openrouterApiKey, undefined);
        assert.ok(h.store.get('ai_config_revision'));
        assert.deepEqual(h.events, ['cnc:ai-config-changed']);
        assert.doesNotMatch(JSON.stringify([...h.store]), /test\.\.\.mask|custom-native-model/);
    });
}

test('Settings rejects a selected provider without a key even when another provider has a saved key', async () => {
    const h = settingsHarness({ok: true, provider: 'openai', gemini: {keys_masked: ['test...mask'], key_count: 1, model: 'gemini-test'}, openai: {model: 'gpt-test'}});
    h.context.openConfig(); await tick();
    await h.context.saveConfig();
    assert.equal(h.saved.length, 0);
    assert.match(h.element('cfgStatus').textContent, /selected provider openai/);
});

test('Settings cannot overwrite saved settings after a failed initial load', async () => {
    const h = settingsHarness({}, {failLoad: true});
    h.context.openConfig(); await tick();
    await h.context.saveConfig();
    assert.equal(h.element('saveCfgBtn').disabled, true);
    assert.equal(h.saved.length, 0);
    assert.match(h.element('cfgStatus').textContent, /Could not load settings/);
});

test('PDF cache fingerprint distinguishes providers, normalizes GPT and excludes masked keys', () => {
    const context = vm.createContext({});
    vm.runInContext(htmlSection(pdfHtml, 'function _aiConfigurationFingerprint(', 'async function _readAiConfiguration('), context);
    const fingerprint = context._aiConfigurationFingerprint;
    assert.notEqual(fingerprint({provider: 'gemini', gemini: {model: 'same'}}), fingerprint({provider: 'openai', openai: {model: 'same'}}));
    assert.equal(fingerprint({provider: 'gpt', openai: {model: 'same'}}), fingerprint({provider: 'openai', openai: {model: 'same'}}));
    assert.equal(fingerprint({}), null);
    assert.doesNotMatch(fingerprint({provider: 'openai', openai: {model: 'same', key_masked: 'test...mask'}}), /mask/);
});

test('already-mounted PDF worker refreshes selected provider before each cache lookup', async () => {
    let provider = 'gemini', reads = 0;
    const seen = [];
    const context = vm.createContext({
        localStorage: {getItem: key => key === 'ai_mode' ? 'own_key' : 'revision'},
        _readAiConfiguration: async () => {reads++; return {provider, [provider]: {model: 'test-model'}};},
        _hashFile: async () => 'hash',
        _cacheGet: (hash, key) => {seen.push(key); return {partName: provider};},
        recompute: row => row, matData: {}, precisionBase: 1,
    });
    vm.runInContext(htmlSection(pdfHtml, 'function _aiConfigurationFingerprint(', 'async function _readAiConfiguration(')
        + htmlSection(pdfHtml, 'const analyzeFile = async (fileObj) => {', 'const startBatchAnalysis = async (mode = \'pending\') => {')
        + ';this.analyzeFile=analyzeFile;', context);
    const file = {id: 'upload-1', file: {name: 'part.pdf'}};
    assert.equal((await context.analyzeFile(file)).partName, 'gemini');
    provider = 'openai';
    assert.equal((await context.analyzeFile(file)).partName, 'openai');
    assert.equal(reads, 2);
    assert.notEqual(seen[0], seen[1]);
    assert.match(pdfHtml, /event\.key === 'ai_config_revision'/);
    assert.match(pdfHtml, /provider: raw\._provider, \[raw\._provider\]: \{ model: raw\._model \}/);
    assert.doesNotMatch(pdfHtml, /มี OpenRouter fallback พร้อม|OpenRouter fallback พร้อม/);
});

test('PDF JSX remains compilable after provider status/cache changes', () => {
    const babel = require('../vendor/babel-standalone.min.js');
    const scripts = [...pdfHtml.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
    const jsx = scripts.find(match => /text\/babel/.test(match[1]));
    assert.ok(jsx);
    assert.doesNotThrow(() => babel.transform(jsx[2], {presets: [['react', {runtime: 'classic'}]]}));
});
