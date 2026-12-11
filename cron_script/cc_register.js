/**
 * CC Play (Emby) 开放注册监控脚本 for Quantumult X
 * 配合每分钟定时任务 (* * * * *)，脚本内每 15 秒执行 1 次（共 4 次）
 * 监控字段: switches.allowPublicRegistration === EXPECTED_ALLOW_REG
 * 通知方式: QX 本地通知 + 企业微信机器人 Webhook
 */

const TARGET_URL = "https://ccemby.eu.org/api/public/bootstrap";
const WECHAT_WEBHOOK = "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=2dc7b850-8987-4dfe-a5fc-b0d656d727ca";

const EXPECTED_ALLOW_REG = true; // 抽离的目标比对值（测试通知时可临时改为 false）
const INTERVAL_MS = 15000;       // 每 15 秒执行一次
const RUNS_PER_MINUTE = 4;        // 每分钟执行 4 次（15s * 4 = 60s）

function randomHex(len = 32) {
  const chars = "0123456789abcdef";
  let out = "";
  for (let i = 0; i < len; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function buildRandomHeaders() {
  const deviceId = `web_${randomHex(32)}`;
  const chromeMajor = Math.floor(Math.random() * (158 - 126 + 1)) + 126;
  const build = Math.floor(Math.random() * 6000) + 1000;
  const patch = Math.floor(Math.random() * 200);
  const fullVersion = `${chromeMajor}.0.${build}.${patch}`;

  const profiles = [
    {
      ua: `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${fullVersion} Safari/537.36`,
      platform: '"macOS"',
      mobile: "?0"
    },
    {
      ua: `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${fullVersion} Safari/537.36`,
      platform: '"Windows"',
      mobile: "?0"
    },
    {
      ua: `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${fullVersion} Safari/537.36`,
      platform: '"Linux"',
      mobile: "?0"
    }
  ];

  const profile = profiles[Math.floor(Math.random() * profiles.length)];

  return {
    "Accept": "*/*",
    "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
    "Connection": "keep-alive",
    "Content-Type": "application/json",
    "Referer": "https://ccemby.eu.org/",
    "Sec-Fetch-Dest": "empty",
    "Sec-Fetch-Mode": "cors",
    "Sec-Fetch-Site": "same-origin",
    "User-Agent": profile.ua,
    "X-Emby-Device-Id": deviceId,
    "sec-ch-ua": `"Chromium";v="${chromeMajor}", "Not.A/Brand";v="24", "Google Chrome";v="${chromeMajor}"`,
    "sec-ch-ua-mobile": profile.mobile,
    "sec-ch-ua-platform": profile.platform
  };
}

function sendWechatNotify(title, content, callback) {
  const payload = {
    msgtype: "markdown",
    markdown: {
      content: `### ${title}\n${content}`
    }
  };

  $task.fetch({
    url: WECHAT_WEBHOOK,
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(payload),
    timeout: 8000
  }).then(
    (resp) => {
      console.log(`[WeChat] 推送状态: ${resp.statusCode} -> ${resp.body}`);
      callback && callback();
    },
    (err) => {
      console.log(`[WeChat] 推送失败: ${JSON.stringify(err)}`);
      callback && callback();
    }
  );
}

function checkOnce(round, onComplete) {
  const headers = buildRandomHeaders();
  console.log(`[CCEmby][第${round}/${RUNS_PER_MINUTE}轮] Device-Id: ${headers["X-Emby-Device-Id"]}`);
  console.log(`[CCEmby][第${round}/${RUNS_PER_MINUTE}轮] User-Agent: ${headers["User-Agent"]}`);

  $task.fetch({
    url: TARGET_URL,
    method: "GET",
    headers: headers,
    timeout: 8000
  }).then(
    (resp) => {
      if (resp.statusCode !== 200) {
        console.log(`[CCEmby][第${round}轮] HTTP 状态码异常: ${resp.statusCode}`);
        onComplete(false);
        return;
      }

      let data = null;
      try {
        data = JSON.parse(resp.body);
      } catch (e) {
        console.log(`[CCEmby][第${round}轮] JSON 解析失败: ${e.message}`);
        onComplete(false);
        return;
      }

      const siteName = (data.branding && data.branding.site_name) || "CC Play";
      const currentAllowReg = data.switches ? data.switches.allowPublicRegistration : undefined;
      const isMatched = currentAllowReg === EXPECTED_ALLOW_REG;
      const emailVerify = Boolean(data.switches && data.switches.requireEmailVerification);
      const turnstile = Boolean(data.switches && data.switches.requireTurnstileOnRegister);

      console.log(`[CCEmby][第${round}轮] ${siteName} | allowPublicRegistration=${currentAllowReg} (目标值=${EXPECTED_ALLOW_REG})`);

      if (isMatched) {
        const qxTitle = `🎉 ${siteName} 注册状态触发提醒`;
        const qxSubtitle = `allowPublicRegistration = ${currentAllowReg}`;
        const qxBody = `检测到目标状态！请尽快前往 https://ccemby.eu.org/ 查看。\n邮箱验证: ${emailVerify ? "需要" : "无需"} | 人机验证: ${turnstile ? "需要" : "无需"}`;

        $notify(qxTitle, qxSubtitle, qxBody, { "open-url": "https://ccemby.eu.org/" });

        const wxContent = [
          `> **站点名称**：${siteName}`,
          `> **注册状态**：<font color="info">${currentAllowReg} (匹配目标值 ${EXPECTED_ALLOW_REG})</font>`,
          `> **邮箱验证**：${emailVerify ? "需要" : "无需"}`,
          `> **人机验证**：${turnstile ? "需要" : "无需"}`,
          `> **注册地址**：[点击前往 ccemby.eu.org](https://ccemby.eu.org/)`
        ].join("\n");

        sendWechatNotify(`${siteName} 注册状态触发提醒`, wxContent, () => {
          onComplete(true);
        });
      } else {
        onComplete(false);
      }
    },
    (err) => {
      console.log(`[CCEmby][第${round}轮] 请求失败: ${JSON.stringify(err)}`);
      onComplete(false);
    }
  );
}

(function main() {
  let currentRound = 1;
  let notifiedInThisCycle = false;

  const scheduleNext = () => {
    if (currentRound > RUNS_PER_MINUTE) {
      $done();
      return;
    }

    const roundNow = currentRound++;
    checkOnce(roundNow, (triggered) => {
      if (triggered) {
        notifiedInThisCycle = true;
      }
      if (notifiedInThisCycle) {
        $done();
        return;
      }
      if (currentRound <= RUNS_PER_MINUTE) {
        setTimeout(scheduleNext, INTERVAL_MS);
      } else {
        $done();
      }
    });
  };

  scheduleNext();
})();