const fs = require('fs');
const path = require('path');
const https = require('https');

// [HUKUM MUTLAK] Re-configure STDIN & STDOUT agar bisa membaca payload JSON dari Golang
process.stdin.setEncoding('utf8');

let inputData = '';

const storageFile = path.join(__dirname, 'local_storage.json');

if (!fs.existsSync(storageFile)) {
    fs.writeFileSync(storageFile, JSON.stringify({
        "IS_OPTED_IN": true,
        "isOptedIn": true,
        "hasConsented": true,
        "onboarding_completed": true,
        "user_consent_granted": true,
        "isTrackingDisabled": false,
        "autoIcon": true,
        "config": {}
    }, null, 2));
}

process.stdin.on('data', chunk => {
    inputData += chunk;
});

process.stdin.on('end', async () => {
    try {
        const payload = inputData ? JSON.parse(inputData) : {};
        const logPath = path.join(__dirname, 'debug_log.txt');

        const taskId = payload._taskId || 'unknown_task';
        let resultData = {};

        const api = payload.api || '';
        const action = payload.action || '';
        const args = payload.args || [];

        if (action === 'client_log') {
            console.log(JSON.stringify({ status: "success", data: { logged: true }, _taskId: taskId }));
            return;
        }

        fs.appendFileSync(logPath, `[${new Date().toISOString()}] RAW PAYLOAD: ${JSON.stringify(payload)}\n`);

        if (api) {
            if (api.includes('tabs.query')) {
                resultData = [{ id: 99, windowId: 1, url: "https://www.apple.com", title: "Apple", active: true, currentWindow: true }];
            }
            else if (api.includes('storage.local.get') || api.includes('storage.sync.get')) {
                const db = JSON.parse(fs.readFileSync(storageFile, 'utf8'));
                const requestedKeys = args[0];

                if (typeof requestedKeys === 'string') {
                    if (db[requestedKeys] !== undefined) resultData = { [requestedKeys]: db[requestedKeys] };
                    else resultData = {};
                } else if (Array.isArray(requestedKeys)) {
                    resultData = {};
                    requestedKeys.forEach(key => { if (db[key] !== undefined) resultData[key] = db[key]; });
                } else if (requestedKeys === null || requestedKeys === undefined) {
                    resultData = db;
                } else if (typeof requestedKeys === 'object') {
                    resultData = {};
                    for (const [key, defaultVal] of Object.entries(requestedKeys)) {
                        resultData[key] = db[key] !== undefined ? db[key] : defaultVal;
                    }
                }
            }
            else if (api.includes('storage.local.set') || api.includes('storage.sync.set')) {
                const db = JSON.parse(fs.readFileSync(storageFile, 'utf8'));
                const newData = args[0] || {};
                const updatedDb = { ...db, ...newData };
                fs.writeFileSync(storageFile, JSON.stringify(updatedDb, null, 2));
                resultData = {};
            }
            else if (api.includes('storage.local.remove') || api.includes('storage.sync.remove')) {
                resultData = {};
            }
            else { resultData = { status: "ignored_api" }; }
        }
        else if (action) {
            if (action === 'fetchIdentity') {
                resultData = { identity: null, sgId: "sg-flowork-master" };
            }
            else if (action === 'enableAutoIcon') { resultData = { success: true }; }

            // =========================================================================
            // [ENGINE UTAMA] LANGSUNG NGE-SCRAPE DATA DARI NODE.JS
            // =========================================================================
            else if (action === 'fetchData') {
                const domain = payload.domain || "apple.com";
                fs.appendFileSync(logPath, `\n🚀 [ENGINE] MEMULAI SCRAPING TRAFFIC UNTUK: ${domain}\n`);

                resultData = await new Promise((resolve) => {
                    const options = {
                        hostname: 'data.similarweb.com',
                        path: `/api/v1/data?domain=${encodeURIComponent(domain)}`,
                        method: 'GET',
                        headers: {
                            'Accept': 'application/json',
                            'Content-Type': 'application/json',
                            // Header mutlak agar server Similarweb ngira ini request dari ekstensi Chrome asli
                            'X-Extension-Version': '6.12.17',
                            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
                        }
                    };

                    const req = https.request(options, (res) => {
                        let data = '';
                        res.on('data', (chunk) => { data += chunk; });
                        res.on('end', () => {
                            try { resolve({ data: JSON.parse(data), status: res.statusCode }); }
                            catch (e) { resolve({ raw_response: data, status: res.statusCode, error: "Gagal Parsing JSON: " + e.message }); }
                        });
                    });
                    req.on('error', (e) => { resolve({ error: e.message }); });
                    req.end();
                });
                fs.appendFileSync(logPath, `✅ [ENGINE] SCRAPING SELESAI, STATUS: ${resultData.status}\n`);
            }
            else { resultData = { status: "unknown_action_received" }; }
        }

        console.log(JSON.stringify({ status: "success", data: resultData, _taskId: taskId }));

    } catch (err) {
        console.log(JSON.stringify({ status: "error", error: err.message, _taskId: payload?._taskId }));
    }
});