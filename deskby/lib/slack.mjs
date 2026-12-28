// Gửi tin riêng qua ứng dụng Slack của Deskby. Không có token thì trả "simulated": tin chỉ hiện trên màn hình.
export function createSlack({ token, fetchImpl = (...a) => fetch(...a) } = {}) {
  return {
    async send(slackId, text) {
      if (!token) return "simulated";
      if (!slackId) return "no_slack_id";
      try {
        const res = await fetchImpl("https://slack.com/api/chat.postMessage", {
          method: "POST",
          headers: { "content-type": "application/json; charset=utf-8", authorization: `Bearer ${token}` },
          body: JSON.stringify({ channel: slackId, text, unfurl_links: false }),
          signal: AbortSignal.timeout(8000),
        });
        const body = await res.json();
        return body.ok ? "sent" : `failed: ${body.error}`;
      } catch (error) {
        return `failed: ${error.message}`;
      }
    },
  };
}
