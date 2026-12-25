#!/usr/bin/env node
/**
 * Remo AI Agent CLI for Codespaces
 * Connects to LiteLLM (Remo Model) on http://host.docker.internal:4000/v1
 */

const http = require('http');
const https = require('https');
const readline = require('readline');
const { URL } = require('url');

const DEFAULT_BASE_URL = process.env.LITELLM_URL || 'http://host.docker.internal:4000/v1';
const DEFAULT_MODEL = process.env.REMO_MODEL || 'ollama/remo';
const API_KEY = process.env.LITELLM_API_KEY || 'sk-remo';

function printBanner() {
    console.log('\x1b[36m%s\x1b[0m', '════════════════════════════════════════════════════════');
    console.log('\x1b[1m\x1b[32m%s\x1b[0m', '  🤖 Remo AI Agent — المساعد الذكي داخل Codespace');
    console.log('\x1b[90m%s\x1b[0m', `  Powered by LiteLLM (${DEFAULT_MODEL})`);
    console.log('\x1b[90m%s\x1b[0m', `  Endpoint: ${DEFAULT_BASE_URL}`);
    console.log('\x1b[36m%s\x1b[0m', '════════════════════════════════════════════════════════\n');
}

async function request(endpoint, options = {}, data = null) {
    const rawUrl = DEFAULT_BASE_URL.replace(/\/+$/, '') + endpoint;
    const url = new URL(rawUrl);
    const client = url.protocol === 'https:' ? https : http;

    return new Promise((resolve, reject) => {
        const req = client.request({
            hostname: url.hostname,
            port: url.port || (url.protocol === 'https:' ? 443 : 80),
            path: url.pathname + url.search,
            method: options.method || 'GET',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${API_KEY}`,
                ...(options.headers || {})
            },
            timeout: 60000
        }, (res) => {
            if (options.stream) {
                return resolve(res);
            }
            let body = '';
            res.on('data', chunk => { body += chunk; });
            res.on('end', () => {
                try {
                    const parsed = body ? JSON.parse(body) : {};
                    resolve({ statusCode: res.statusCode, data: parsed, raw: body });
                } catch {
                    resolve({ statusCode: res.statusCode, raw: body });
                }
            });
        });

        req.on('error', (err) => {
            // Friendly error for docker internal connection
            if (err.code === 'ENOTFOUND' || err.code === 'ECONNREFUSED') {
                reject(new Error(`تعذر الاتصال بـ Remo AI على (${rawUrl}). تأكد من تشغيل LiteLLM على المنفذ 4000.`));
            } else {
                reject(err);
            }
        });
        req.on('timeout', () => {
            req.destroy();
            reject(new Error('انتهت مهلة الاتصال بـ Remo AI (Timeout).'));
        });

        if (data) req.write(JSON.stringify(data));
        req.end();
    });
}

async function testConnection() {
    console.log(`\x1b[33mجاري فحص الاتصال بمحرك Remo AI (${DEFAULT_BASE_URL})...\x1b[0m`);
    try {
        const res = await request('/models');
        if (res.statusCode >= 200 && res.statusCode < 300) {
            console.log('\x1b[32m✓ الاتصال ناجح ومحرك Remo AI جاهز للعمل!\x1b[0m');
            const models = res.data?.data?.map(m => m.id) || [];
            console.log('\x1b[90mالنماذج المتاحة:\x1b[0m', models.join(', ') || 'ollama/remo');
        } else {
            console.log(`\x1b[31mاستجاب الخادم برمز (${res.statusCode}): ${res.raw}\x1b[0m`);
        }
    } catch (err) {
        console.error('\x1b[31m✗ خطأ في الاتصال:\x1b[0m', err.message);
    }
}

async function streamChat(messages) {
    try {
        const res = await request('/chat/completions', { method: 'POST', stream: true }, {
            model: DEFAULT_MODEL,
            messages,
            stream: true,
            temperature: 0.7
        });

        if (res.statusCode !== 200) {
            let errBody = '';
            res.on('data', c => errBody += c);
            await new Promise(r => res.on('end', r));
            console.error(`\x1b[31mخطأ من المحرك (${res.statusCode}): ${errBody}\x1b[0m`);
            return;
        }

        process.stdout.write('\x1b[32mRemo: \x1b[0m');
        let fullResponse = '';
        let buffer = '';

        return new Promise((resolve) => {
            res.on('data', (chunk) => {
                buffer += chunk.toString();
                const lines = buffer.split('\n');
                buffer = lines.pop(); // keep last incomplete line

                for (const line of lines) {
                    const trimmed = line.trim();
                    if (!trimmed || !trimmed.startsWith('data:')) continue;
                    const jsonStr = trimmed.replace(/^data:\s*/, '').trim();
                    if (jsonStr === '[DONE]') {
                        process.stdout.write('\n\n');
                        return resolve(fullResponse);
                    }
                    try {
                        const parsed = JSON.parse(jsonStr);
                        const token = parsed.choices?.[0]?.delta?.content || '';
                        if (token) {
                            process.stdout.write(token);
                            fullResponse += token;
                        }
                    } catch {}
                }
            });

            res.on('end', () => {
                process.stdout.write('\n\n');
                resolve(fullResponse);
            });
        });

    } catch (err) {
        console.error('\x1b[31m✗ تعذر التحدث مع Remo AI:\x1b[0m', err.message);
    }
}

async function main() {
    const args = process.argv.slice(2);

    if (args.includes('--test') || args.includes('-t')) {
        await testConnection();
        process.exit(0);
    }

    if (args.includes('--help') || args.includes('-h')) {
        printBanner();
        console.log('الاستخدام:');
        console.log('  remo                         بدء محادثة تفاعلية مع Remo AI');
        console.log('  remo "السؤال أو الكود"      طرح سؤال سريع والحصول على إجابة');
        console.log('  remo --test                 فحص الاتصال بمحرك LiteLLM');
        console.log('  remo --help                 عرض هذه المساعدة\n');
        process.exit(0);
    }

    // Direct question via command-line argument
    if (args.length > 0) {
        const query = args.join(' ');
        const messages = [
            { role: 'system', content: 'You are Remo, a smart, fast, helpful AI coding assistant inside Codespace. You write clean, working code and assist the developer.' },
            { role: 'user', content: query }
        ];
        await streamChat(messages);
        process.exit(0);
    }

    // Interactive REPL Mode
    printBanner();
    console.log('\x1b[90mاكتب سؤالك أو اطلب كوداً، واكتب exit للخروج.\x1b[0m\n');

    const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
        prompt: '\x1b[1m\x1b[34mأنت: \x1b[0m'
    });

    const conversation = [
        { role: 'system', content: 'You are Remo, a smart, fast, helpful AI coding assistant inside Codespace. You write clean, working code and assist the developer.' }
    ];

    rl.prompt();

    rl.on('line', async (line) => {
        const input = line.trim();
        if (!input) {
            rl.prompt();
            return;
        }
        if (input.toLowerCase() === 'exit' || input.toLowerCase() === 'quit') {
            console.log('إلى اللقاء!');
            process.exit(0);
        }

        conversation.push({ role: 'user', content: input });
        rl.pause();
        const reply = await streamChat(conversation);
        if (reply) {
            conversation.push({ role: 'assistant', content: reply });
        }
        rl.resume();
        rl.prompt();
    });
}

main();
