'use strict';

const PROVIDERS = Object.freeze(['gemini', 'openrouter', 'openai']);
const DEFAULT_MODELS = Object.freeze({
    gemini: 'gemini-2.0-flash-exp',
    openrouter: 'qwen/qwen2.5-vl-72b-instruct',
    openai: 'gpt-4o-mini',
});
const own = (object, field) => Object.prototype.hasOwnProperty.call(object || {}, field);
const clean = value => typeof value === 'string' ? value.trim() : '';

function normalizeProvider(value) {
    const provider = clean(value).toLowerCase();
    return provider === 'gpt' ? 'openai' : provider;
}

function configuredKeys(config, provider, env = {}) {
    const section = config?.[provider] || {};
    // An explicitly cleared setting must not resurrect a cached environment key.
    if (provider === 'gemini' && Array.isArray(section.api_keys)) {
        return [...new Set(section.api_keys.map(clean).filter(Boolean))];
    }
    if (own(section, 'api_key')) return clean(section.api_key) ? [clean(section.api_key)] : [];
    const value = provider === 'gemini'
        ? clean(env.GOOGLE_API_KEY) || clean(env.GEMINI_API_KEY)
        : clean(env[provider === 'openai' ? 'OPENAI_API_KEY' : 'OPENROUTER_API_KEY']);
    return value ? [value] : [];
}

/** Snapshot the provider, model and credentials before the first asynchronous step.
 * Legacy configs without a provider select the first configured provider once;
 * an error never authorizes a paid call to a different provider or model.
 */
function createProviderSnapshot(config = {}, env = {}, initialEnvProvider = '') {
    const requested = normalizeProvider(config.provider || initialEnvProvider);
    if (requested && !PROVIDERS.includes(requested)) {
        throw Object.assign(new Error('Unsupported AI provider — กรุณาเลือก Provider ใน Settings'), { code: 'UNSUPPORTED_PROVIDER', status: 400 });
    }
    const provider = requested || PROVIDERS.find(name => configuredKeys(config, name, env).length) || 'gemini';
    const keys = configuredKeys(config, provider, env);
    if (!keys.length) {
        throw Object.assign(new Error(`ยังไม่ได้ตั้งค่า API key สำหรับ ${provider} ที่เลือก — กรุณาตรวจสอบ Settings / No API key configured for selected provider`), {
            code: 'NO_SELECTED_PROVIDER_KEY', status: 400, provider,
        });
    }
    const envModel = provider === 'gemini' ? env.GEMINI_MODEL : env[provider === 'openai' ? 'OPENAI_MODEL' : 'OPENROUTER_MODEL'];
    const model = clean(config?.[provider]?.model) || clean(envModel) || DEFAULT_MODELS[provider];
    return Object.freeze({ provider, model, keys: Object.freeze(keys), explicit: !!requested });
}

function normalizeFinishReason(value, provider) {
    const reason = clean(value).toLowerCase();
    if (reason === 'stop') return 'STOP';
    if (reason === 'length') return 'MAX_TOKENS';
    return reason ? `${provider.toUpperCase()}_${reason.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}` : 'UNKNOWN';
}

function safeProviderFailure(error, provider) {
    const source = error?.lastErr || error;
    const status = Number(source?.response?.status || source?.status) || 0;
    const name = PROVIDERS.includes(provider) ? provider : 'AI';
    // Inspect provider details only to choose a fixed, non-sensitive category.
    // Never return/log the raw body, URL, headers, echoed prompt or credentials.
    const rawMessage = String(source?.response?.data?.error?.message || source?.message || '');
    const transportCode = String(source?.transportCode || source?.code || '');
    const rawStatus = String(source?.response?.data?.error?.status || '');
    const upstreamErrorStatus = ['INVALID_ARGUMENT', 'UNAUTHENTICATED', 'PERMISSION_DENIED',
        'RESOURCE_EXHAUSTED', 'NOT_FOUND', 'FAILED_PRECONDITION', 'DEADLINE_EXCEEDED',
        'UNAVAILABLE', 'INTERNAL'].includes(rawStatus) ? rawStatus : undefined;
    let failureKind = 'unknown';
    let detail = 'ผู้ให้บริการไม่สามารถตอบกลับได้ กรุณาลองใหม่ / Provider request failed';
    if ([401, 403].includes(status) || ['UNAUTHENTICATED', 'PERMISSION_DENIED'].includes(upstreamErrorStatus)
        || (status === 400 && /API[_\s-]?KEY[_\s-]?(?:INVALID|EXPIRED|REVOKED)|api key (?:is )?not valid|invalid (?:google )?api key/i.test(rawMessage))) {
        failureKind = 'auth';
        detail = 'API key ไม่มีสิทธิ์หรือไม่ถูกต้อง กรุณาตรวจสอบ Settings / Check API key permissions';
    } else if (status === 429 || upstreamErrorStatus === 'RESOURCE_EXHAUSTED') {
        failureKind = 'quota';
        detail = 'API key ถึงขีดจำกัดหรือโควตาเต็ม / Rate limit or quota exhausted';
    } else if (['ECONNABORTED', 'ETIMEDOUT'].includes(transportCode) || status === 408 || status === 504 || upstreamErrorStatus === 'DEADLINE_EXCEEDED') {
        failureKind = 'timeout';
        detail = 'หมดเวลารอผู้ให้บริการ กรุณาลองใหม่ / Provider request timed out';
    } else if (['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ECONNRESET', 'ENETUNREACH',
        'EHOSTUNREACH', 'ERR_NETWORK', 'CERT_HAS_EXPIRED', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
        'DEPTH_ZERO_SELF_SIGNED_CERT', 'SELF_SIGNED_CERT_IN_CHAIN'].includes(transportCode)) {
        failureKind = 'network';
        detail = 'เชื่อมต่อผู้ให้บริการไม่ได้ กรุณาตรวจอินเทอร์เน็ต Proxy หรือใบรับรอง / Check connection, proxy or certificate';
    } else if (status === 404 || upstreamErrorStatus === 'NOT_FOUND') {
        failureKind = 'model_not_found';
        detail = 'ไม่พบโมเดลที่เลือกหรือโมเดลไม่รองรับการอ่านไฟล์ กรุณาตรวจ Settings / Selected model not found or file analysis unsupported';
    } else if ([400, 422].includes(status) || ['INVALID_ARGUMENT', 'FAILED_PRECONDITION'].includes(upstreamErrorStatus)) {
        failureKind = 'invalid_request';
        detail = 'ผู้ให้บริการไม่รองรับรูปแบบคำขอหรือไฟล์นี้ กรุณาตรวจโมเดลและไฟล์ / Check model, request format and file support';
    } else if (status >= 500 && status < 600 || ['UNAVAILABLE', 'INTERNAL'].includes(upstreamErrorStatus)) {
        failureKind = 'unavailable';
        detail = 'ผู้ให้บริการขัดข้องหรือมีผู้ใช้งานมาก กรุณาลองใหม่ภายหลัง / Provider unavailable or overloaded';
    }
    const message = `${name}: ${detail} (ไม่มีการเปลี่ยน Provider อัตโนมัติ / No automatic provider fallback)`;
    return { code: 'AI_PROVIDER_ERROR', failureKind, provider: name, upstreamStatus: status || undefined,
        upstreamErrorStatus, error: message, friendly: message };
}

module.exports = { configuredKeys, createProviderSnapshot, normalizeProvider, normalizeFinishReason, safeProviderFailure };
