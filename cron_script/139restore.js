/**
 * 139云盘回收站分页获取 + 并发恢复（Quantumult X 脚本版）
 * 注意：QX JS 运行时为单线程事件循环，并发通过 Promise.all / 并发池实现。
 */

const LIST_URL = "https://personal-kd-njs.yun.139.com/hcy/recyclebin/list";
const RESTORE_URL = "https://personal-kd-njs.yun.139.com/hcy/recyclebin/batchRestore";

// ==================== 核心开关与参数 ====================
const ENABLE_CONCURRENT_RESTORE = true;
// 并发上限：设为 null 表示一次性全部并发（数量极大时建议设如 20~50 避免触发网关限流或超时）
const MAX_CONCURRENCY = null;
// 单次请求超时时间（秒），QX $task.fetch timeout 单位为秒
const REQUEST_TIMEOUT = 30;
// 手动指定 fileId 列表；非空时不请求回收站列表接口
const MANUAL_FILE_IDS = [];
// 是否在每次请求时重新随机 UA 相关头；false = 每次启动随机生成一套固定使用
const RANDOMIZE_UA_PER_REQUEST = true;

const PAGE_SIZE = 100;
const MAX_PAGES = 200;

// ==================== 用户授权与签名变量 ====================
const AUTH_TOKEN =
  "Basic cGM6MTY2MjA3OTYxODI6czNEZU1Rejh8MXxSQ1N8MTc5OTg2MTEyMjUzM3xPT3IzYzFpZDdvN3oyQkh3dWIuUXUuUGpnaGh5Rk0uTW1wWXJrbHlyV1Q1V05PLm9RVnBWZkhFcmx5OGMuMFZiR0ozUTR1R2pHU2V0SExScXJSYWh3OVV5RlQ2M0lrT2twNDNkaWpZNnZYTXd4Y1kycC5lSFpJb19SaU56enE4SGNzMTZ3XzJGekRlblBHd0l1QUJWSjhJM080OWpGa095UTU2c3AweFpkNjAt";

const MCLOUD_SKEY =
  "HN4HJCr9l6DHhBb6JKK4hrmaE1MjJT9W3yyBTS3QA8B/r83UPGKgrcbtIIJoSLMxVHeb4clAh0j2+Ycveh8RBUBR9w84sEtBFumafEraOqjhvUgXs5o/VTHSdpxo8puRaaPTN1q1afXCqNk3vsuc0usHtRTMrrJajARPWvAdNh0=";

const LIST_MCLOUD_SIGN = "1797318181495,rnJo3SyyZcstkhjX,0CC82200BCBCC35242C42B4F9D8F3DC4";
const RESTORE_MCLOUD_SIGN = "2026-12-15 15:00:18,v1AvvvD3i37jWkMx,8509BB7B9601664179CA8CDDD10AB563";
// ========================================================

const UA_PROFILES = [
  {
    osUa: "Macintosh; Intel Mac OS X 10_15_7",
    platformCh: '"macOS"',
    deviceOs: "macos 10.15.7",
    chromeMajor: "158",
    chromeFull: "158.0.0.0",
    brandLabel: "Google Chrome",
  },
  {
    osUa: "Macintosh; Intel Mac OS X 14_7_2",
    platformCh: '"macOS"',
    deviceOs: "macos 14.7.2",
    chromeMajor: "158",
    chromeFull: "158.0.0.0",
    brandLabel: "Google Chrome",
  },
  {
    osUa: "Windows NT 10.0; Win64; x64",
    platformCh: '"Windows"',
    deviceOs: "windows 10",
    chromeMajor: "158",
    chromeFull: "158.0.0.0",
    brandLabel: "Google Chrome",
  },
  {
    osUa: "Windows NT 10.0; Win64; x64",
    platformCh: '"Windows"',
    deviceOs: "windows 10",
    chromeMajor: "146",
    chromeFull: "146.0.0.0",
    brandLabel: "Google Chrome",
  },
  {
    osUa: "Windows NT 10.0; Win64; x64",
    platformCh: '"Windows"',
    deviceOs: "windows 10",
    chromeMajor: "146",
    chromeFull: "146.0.0.0",
    brandLabel: "Microsoft Edge",
  },
  {
    osUa: "Macintosh; Intel Mac OS X 13_6_9",
    platformCh: '"macOS"',
    deviceOs: "macos 13.6.9",
    chromeMajor: "145",
    chromeFull: "145.0.0.0",
    brandLabel: "Google Chrome",
  },
];

function randomDeviceHash() {
  const chars = "0123456789abcdef";
  let out = "";
  for (let i = 0; i < 32; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function generateUaHeaders(clientVer = "7.18.3") {
  const profile = UA_PROFILES[Math.floor(Math.random() * UA_PROFILES.length)];
  const devHash = randomDeviceHash();
  const major = profile.chromeMajor;
  const full = profile.chromeFull;
  const osUa = profile.osUa;
  const brand = profile.brandLabel;

  const userAgent =
    brand === "Microsoft Edge"
      ? `Mozilla/5.0 (${osUa}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${full} Safari/537.36 Edg/${full}`
      : `Mozilla/5.0 (${osUa}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${full} Safari/537.36`;

  const secChUa =
    brand === "Microsoft Edge"
      ? `"Chromium";v="${major}", "Not.A/Brand";v="24", "Microsoft Edge";v="${major}"`
      : `"Chromium";v="${major}", "Not.A/Brand";v="24", "Google Chrome";v="${major}"`;

  const deviceInfo = `||9|${clientVer}|chrome|${full}|${devHash}||${profile.deviceOs}||zh-CN|||`;
  const clientInfo = `${deviceInfo}dW5kZWZpbmVk||`;

  return {
    "User-Agent": userAgent,
    "sec-ch-ua": secChUa,
    "sec-ch-ua-mobile": "?0",
    "sec-ch-ua-platform": profile.platformCh,
    "x-deviceinfo": deviceInfo,
    "x-DeviceInfo": deviceInfo,
    "x-yun-client-info": clientInfo,
    "X-Yun-Client-Info": clientInfo,
  };
}

function buildListHeaders() {
  return {
    Host: "personal-kd-njs.yun.139.com",
    Accept: "application/json, text/plain, */*",
    "Accept-Language": "zh-CN,zh;q=0.9",
    Authorization: AUTH_TOKEN,
    Caller: "web",
    "Cms-Device": "default",
    Connection: "keep-alive",
    "Content-Type": "application/json;charset=UTF-8",
    "Mcloud-Channel": "1000101",
    "Mcloud-Client": "10701",
    "Mcloud-Sign": LIST_MCLOUD_SIGN,
    "Mcloud-Version": "7.14.0",
    Origin: "https://yun.139.com",
    Referer: "https://yun.139.com/",
    "Sec-Fetch-Dest": "empty",
    "Sec-Fetch-Mode": "cors",
    "Sec-Fetch-Site": "same-site",
    "X-Yun-Api-Version": "v1",
    "X-Yun-App-Channel": "10000034",
    ...generateUaHeaders("7.18.1"),
  };
}

function buildRestoreHeaders() {
  return {
    Host: "personal-kd-njs.yun.139.com",
    Accept: "application/json, text/plain, */*",
    "Accept-Language": "zh-CN,zh;q=0.9",
    Authorization: AUTH_TOKEN,
    caller: "web",
    "cms-device": "default",
    Connection: "keep-alive",
    "Content-Type": "application/json;charset=UTF-8",
    "inner-hcy-router-https": "1",
    "mcloud-channel": "1000101",
    "mcloud-client": "10701",
    "mcloud-route": "001",
    "mcloud-sign": RESTORE_MCLOUD_SIGN,
    "mcloud-skey": MCLOUD_SKEY,
    "mcloud-version": "7.18.3",
    Origin: "https://yun.139.com",
    Priority: "u=1, i",
    Referer: "https://yun.139.com/",
    "Sec-Fetch-Dest": "empty",
    "Sec-Fetch-Mode": "cors",
    "Sec-Fetch-Site": "same-site",
    "x-huawei-channelsrc": "10000034",
    "x-inner-ntwk": "2",
    "x-m4c-caller": "PC",
    "x-m4c-src": "10002",
    "x-svctype": "1",
    "x-yun-api-version": "v1",
    "x-yun-app-channel": "10000034",
    "x-yun-channel-source": "10000034",
    "x-yun-module-type": "100",
    "x-yun-svc-type": "1",
    ...generateUaHeaders("7.18.3"),
  };
}

const DEFAULT_LIST_HEADERS = buildListHeaders();
const DEFAULT_RESTORE_HEADERS = buildRestoreHeaders();

function qxRequest(url, headers, bodyObj) {
  const t0 = Date.now();
  return new Promise((resolve, reject) => {
    $task
      .fetch({
        url,
        method: "POST",
        headers,
        body: JSON.stringify(bodyObj),
        timeout: REQUEST_TIMEOUT,
      })
      .then(
        (resp) => {
          const elapsedMs = Date.now() - t0;
          const status = resp.statusCode || 0;
          const rawBody = resp.body || "";
          resolve({ status, rawBody, elapsedMs });
        },
        (err) => {
          const elapsedMs = Date.now() - t0;
          reject({ error: String(err), elapsedMs });
        }
      );
  });
}

function extractPageItemsAndCursor(data) {
  const root = data && typeof data.data === "object" && data.data !== null ? data.data : data;
  if (!root || typeof root !== "object") {
    return { items: [], nextCursor: null, hasMore: false };
  }

  let items = null;
  for (const key of ["items", "list", "recycleBinList", "fileList", "records", "rows"]) {
    if (Array.isArray(root[key])) {
      items = root[key];
      break;
    }
  }
  if (!items && root.pageInfo && typeof root.pageInfo === "object") {
    for (const key of ["items", "list", "records", "rows"]) {
      if (Array.isArray(root.pageInfo[key])) {
        items = root.pageInfo[key];
        break;
      }
    }
  }
  if (!items) items = [];

  let nextCursor = null;
  let hasMore = null;

  if (root.pageInfo && typeof root.pageInfo === "object") {
    for (const ck of ["nextPageCursor", "pageCursor", "cursor", "nextCursor"]) {
      if (root.pageInfo[ck]) {
        nextCursor = String(root.pageInfo[ck]);
        break;
      }
    }
    for (const hk of ["hasMore", "isMore", "more"]) {
      if (typeof root.pageInfo[hk] === "boolean") {
        hasMore = root.pageInfo[hk];
        break;
      }
    }
  }

  if (!nextCursor) {
    for (const ck of ["nextPageCursor", "pageCursor", "cursor", "nextCursor"]) {
      if (root[ck]) {
        nextCursor = String(root[ck]);
        break;
      }
    }
  }
  if (hasMore === null) {
    for (const hk of ["hasMore", "isMore", "more"]) {
      if (typeof root[hk] === "boolean") {
        hasMore = root[hk];
        break;
      }
    }
  }

  return { items, nextCursor, hasMore };
}

function extractFileId(item) {
  if (!item || typeof item !== "object") return null;
  for (const k of ["fileId", "id", "fid", "file_id", "contentId"]) {
    const val = item[k];
    if (typeof val === "string" && val.length > 0) return val;
  }
  return null;
}

async function collectAllRecyclebinFileIds() {
  const fileIds = [];
  const seenIds = new Set();
  const seenCursors = new Set([null]);
  let cursor = null;
  let pageNum = 0;

  while (pageNum < MAX_PAGES) {
    pageNum++;
    let respJson;
    try {
      const headers = RANDOMIZE_UA_PER_REQUEST ? buildListHeaders() : DEFAULT_LIST_HEADERS;
      const { status, rawBody } = await qxRequest(LIST_URL, headers, {
        pageInfo: { pageSize: PAGE_SIZE, pageCursor: cursor },
      });
      if (status < 200 || status >= 300) {
        console.log(`[LIST][PAGE ${pageNum}] HTTP ${status} -> ${rawBody}`);
        break;
      }
      respJson = JSON.parse(rawBody);
    } catch (e) {
      console.log(`[LIST][PAGE ${pageNum}] ERROR -> ${JSON.stringify(e)}`);
      break;
    }

    if (pageNum === 1 && respJson && typeof respJson === "object") {
      console.log(`[DEBUG][PAGE 1] 响应顶层 keys: ${JSON.stringify(Object.keys(respJson))}`);
    }

    const { items, nextCursor, hasMore } = extractPageItemsAndCursor(respJson);
    const pageIds = [];
    for (const item of items) {
      const fid = extractFileId(item);
      if (fid && !seenIds.has(fid)) {
        seenIds.add(fid);
        pageIds.append ? pageIds.append(fid) : pageIds.push(fid);
      }
    }

    fileIds.push(...pageIds);
    console.log(
      `[LIST][PAGE ${pageNum}] 本页条目: ${items.length} | 新增 fileId: ${pageIds.length} | ` +
        `累计: ${fileIds.length} | next_cursor: ${nextCursor} | has_more: ${hasMore}`
    );

    if (!items.length) break;
    if (hasMore === false) break;
    if (!nextCursor || nextCursor === cursor || seenCursors.has(nextCursor)) break;

    seenCursors.add(nextCursor);
    cursor = nextCursor;
  }

  return fileIds;
}

async function sendOne(idx, fileId) {
  const headers = RANDOMIZE_UA_PER_REQUEST ? buildRestoreHeaders() : DEFAULT_RESTORE_HEADERS;
  try {
    const { status, rawBody, elapsedMs } = await qxRequest(RESTORE_URL, headers, {
      fileIds: [fileId],
    });
    return { idx, fileId, code: `HTTP_${status}`, elapsedMs, body: rawBody };
  } catch (err) {
    return {
      idx,
      fileId,
      code: "EXC",
      elapsedMs: err && typeof err.elapsedMs === "number" ? err.elapsedMs : 0,
      body: JSON.stringify(err),
    };
  }
}

async function runWithConcurrencyLimit(tasks, limit) {
  if (!limit || limit >= tasks.length) {
    return Promise.all(tasks.map((fn) => fn()));
  }
  const results = new Array(tasks.length);
  let nextIdx = 0;

  async function worker() {
    while (true) {
      const current = nextIdx++;
      if (current >= tasks.length) break;
      results[current] = await tasks[current]();
    }
  }

  const workers = Array.from({ length: Math.max(1, limit) }, () => worker());
  await Promise.all(workers);
  return results;
}

async function runStressRestore(fileIds) {
  const total = fileIds.length;
  if (total === 0) {
    console.log("[WARN] 没有可并发恢复的 fileId");
    return;
  }

  const concurrencyLabel = MAX_CONCURRENCY == null ? `全部(${total})` : String(MAX_CONCURRENCY);
  console.log(`\n[STRESS][START] 任务数: ${total}，并发度: ${concurrencyLabel}，无间隔、无重试`);

  const wallStart = Date.now();
  const stats = {};
  const latencies = [];

  const tasks = fileIds.map((fid, i) => () => sendOne(i + 1, fid));
  const results = await runWithConcurrencyLimit(tasks, MAX_CONCURRENCY);

  for (const r of results) {
    stats[r.code] = (stats[r.code] || 0) + 1;
    latencies.push(r.elapsedMs);
    const idxStr = String(r.idx).padStart(2, "0");
    console.log(`[#${idxStr}] ${r.fileId} | ${r.code} | ${r.elapsedMs.toFixed(1)}ms | ${r.body}`);
  }

  const totalMs = Date.now() - wallStart;
  const avgMs = latencies.reduce((a, b) => a + b, 0) / latencies.length;
  const maxMs = Math.max(...latencies);
  const minMs = Math.min(...latencies);

  const summary =
    `总耗时: ${totalMs}ms | 单次耗时(min/avg/max): ${minMs.toFixed(1)}/${avgMs.toFixed(1)}/${maxMs.toFixed(1)}ms | ` +
    `状态: ${JSON.stringify(stats)}`;
  console.log(`\n[STRESS][DONE] ${summary}`);
  $notify("139云盘回收站恢复完成", `共处理 ${total} 个文件`, summary);
}

(async () => {
  console.log(`[UA] 当前采样 User-Agent: ${DEFAULT_RESTORE_HEADERS["User-Agent"]}`);

  const manualClean = Array.isArray(MANUAL_FILE_IDS)
    ? MANUAL_FILE_IDS.filter((x) => typeof x === "string" && x.trim().length > 0).map((x) => x.trim())
    : [];

  let allFileIds;
  if (manualClean.length > 0) {
    allFileIds = Array.from(new Set(manualClean));
    console.log(`[MODE] 使用手动指定的 ${allFileIds.length} 个 fileId，跳过列表查询接口`);
  } else {
    console.log(`[MODE] 手动列表为空，开始分页查询回收站列表（每页 ${PAGE_SIZE} 条）...`);
    allFileIds = await collectAllRecyclebinFileIds();
  }

  console.log(`[IDS] 共 ${allFileIds.length} 个唯一 fileId：`);
  console.log(JSON.stringify(allFileIds, null, 4));

  if (ENABLE_CONCURRENT_RESTORE) {
    await runStressRestore(allFileIds);
  } else {
    console.log("\n[SKIP] ENABLE_CONCURRENT_RESTORE = false，未发起并发恢复请求");
  }

  $done();
})().catch((e) => {
  console.log(`[FATAL] ${JSON.stringify(e)}`);
  $done();
});