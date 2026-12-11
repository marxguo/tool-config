/**
 * CC Play (Emby) 开放注册监控脚本 for Quantumult X
 * 监控字段: switches.allowPublicRegistration === true
 * 通知方式: QX 本地通知 + 企业微信机器人 Webhook
 */

const TARGET_URL = "https://ccemby.eu.org/api/public/bootstrap";
const WECHAT_WEBHOOK = "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=2dc7b850-8987-4dfe-a5fc-b0d656d727ca";

// 随机生成 32 位十六进制字符串
function randomHex(len = 32) {
  const chars = "0123456789abcdef";
  let out = "";
  for (let i = 0; i < len; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

// 生成随机 User-Agent 及配套请求头
function buildRandomHeaders() {
  const deviceId = `web_${randomHex(32)}`;
  const chromeMajor = Math.floor(Math.random() * (158 - 126 + 1)) + 126; // 126 ~ 158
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

// 发送企业微信机器人通知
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
    body: JSON.stringify(payload)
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

// 主流程
(function main() {
  const headers = buildRandomHeaders();
  console.log(`[CCEmby] Device-Id: ${headers["X-Emby-Device-Id"]}`);
  console.log(`[CCEmby] User-Agent: ${headers["User-Agent"]}`);

  $task.fetch({
    url: TARGET_URL,
    method: "GET",
    headers: headers,
    timeout: 10000
  }).then(
    (resp) => {
      if (resp.statusCode !== 200) {
        console.log(`[CCEmby] HTTP 状态码异常: ${resp.statusCode}`);
        $done();
        return;
      }

      let data = null;
      try {
        data = JSON.parse(resp.body);
      } catch (e) {
        console.log(`[CCEmby] JSON 解析失败: ${e.message}`);
        $done();
        return;
      }

      const siteName = (data.branding && data.branding.site_name) || "CC Play";
      const allowReg = Boolean(data.switches && data.switches.allowPublicRegistration === true);
      const emailVerify = Boolean(data.switches && data.switches.requireEmailVerification);
      const turnstile = Boolean(data.switches && data.switches.requireTurnstileOnRegister);

      console.log(`[CCEmby] ${siteName} | allowPublicRegistration=${allowReg}`);

      if (allowReg) {
        const qxTitle = `🎉 ${siteName} 开放注册提醒`;
        const qxSubtitle = "allowPublicRegistration = true";
        const qxBody = `站点已开放公开注册！请尽快前往 https://ccemby.eu.org/ 注册。\n邮箱验证: ${emailVerify ? "需要" : "无需"} | 人机验证: ${turnstile ? "需要" : "无需"}`;

        $notify(qxTitle, qxSubtitle, qxBody, { "open-url": "https://ccemby.eu.org/" });

        const wxContent = [
          `> **站点名称**：${siteName}`,
          `> **注册状态**：<font color="info">已开放公开注册 (true)</font>`,
          `> **邮箱验证**：${emailVerify ? "需要" : "无需"}`,
          `> **人机验证**：${turnstile ? "需要" : "无需"}`,
          `> **注册地址**：[点击前往 ccemby.eu.org](https://ccemby.eu.org/)`
        ].join("\n");

        sendWechatNotify(`${siteName} 开放注册提醒`, wxContent, () => {
          $done();
        });
      } else {
        $done();
      }
    },
    (err) => {
      console.log(`[CCEmby] 请求失败: ${JSON.stringify(err)}`);
      $done();
    }
  );
})();