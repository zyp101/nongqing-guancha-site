#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""农情观察 · 腾讯云 CloudBase 免费环境续期每日提醒邮件。

规则：
- 2027-02-25 起至 2027-04-09（含），每天北京时间 09:00 发送一封；
- 续期完成后，按邮件中的链接提交标题为「CloudBase续期已完成」的 GitHub Issue，
  后续每日提醒自动停止；
- workflow_dispatch 传 test_now=true 时可立即发送一封配置测试邮件。
"""
from __future__ import annotations

import html
import json
import os
import smtplib
import ssl
import sys
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta, timezone
from email.message import EmailMessage
from email.utils import formataddr, formatdate, make_msgid

CST = timezone(timedelta(hours=8))
REMIND_START = date(2027, 2, 25)
REMIND_END = date(2027, 4, 9)
EXPIRY_DATE = date(2027, 3, 25)
EXPIRY = "2027-03-25 23:59:59"
ENV_ID = "cloud1-d5g3eh9oybd981523"
FUNCTION_NAME = "nq-admin-api"
CONSOLE_URL = "https://console.cloud.tencent.com/tcb"
DEFAULT_REPO = "zyp101/nongqing-guancha-site"
STOP_TITLE = "CloudBase续期已完成"


def now_cst() -> datetime:
    return datetime.now(CST)


def has_stop_issue() -> bool:
    token = os.environ.get("GITHUB_TOKEN", "").strip()
    repo = os.environ.get("GITHUB_REPOSITORY", DEFAULT_REPO).strip() or DEFAULT_REPO
    if not token:
        return False
    url = f"https://api.github.com/repos/{repo}/issues?state=all&per_page=100"
    req = urllib.request.Request(url, headers={
        "Authorization": f"Bearer {token}",
        "Accept": "application/vnd.github+json",
        "User-Agent": "nq-renewal-reminder",
    })
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            items = json.loads(resp.read().decode("utf-8")) or []
        return any(STOP_TITLE in (str(it.get("title") or "")) for it in items if isinstance(it, dict))
    except Exception as exc:
        print(f"[warn] 检查续期完成登记失败，继续发送提醒：{exc}")
        return False


def stop_issue_url() -> str:
    repo = os.environ.get("GITHUB_REPOSITORY", DEFAULT_REPO).strip() or DEFAULT_REPO
    params = urllib.parse.urlencode({
        "title": STOP_TITLE,
        "body": "我已续期并确认 CloudBase 新到期时间，请停止每日续期提醒。",
    })
    return f"https://github.com/{repo}/issues/new?{params}"


def build_content(now: datetime, is_test: bool):
    d = now.date()
    day_n = (d - REMIND_START).days + 1
    days_left = (EXPIRY_DATE - d).days
    if days_left > 1:
        status = f"距离到期还有 {days_left} 天"
    elif days_left == 1:
        status = "明天到期"
    elif days_left == 0:
        status = "今天到期（23:59:59 前请完成续期）"
    else:
        status = f"已到期 {-days_left} 天，请尽快在 15 天隔离期内续费恢复"

    if is_test:
        subject = "【配置测试】【农情观察】CloudBase 免费环境续期每日提醒"
    else:
        subject = f"【农情观察·每日提醒第{day_n}天】CloudBase 环境 {EXPIRY} 到期，{status}"

    steps = [
        "登录腾讯云控制台，进入「云开发 CloudBase」控制台。",
        f"选择环境 ID：{ENV_ID}（后台云函数：{FUNCTION_NAME}）。",
        "打开环境概览 / 套餐与计费 / 续费入口，找到免费体验版环境的「续费」或「续期」按钮。",
        "选择免费续期 6 个月，确认订单金额为 0 元后提交。",
        "续期成功后回到环境概览，确认新的到期时间已更新（预计顺延至 2027-09-25）。",
        "续期完成后，点击本邮件中的「我已续期，停止每日提醒」链接提交登记，次日不再发送提醒。",
    ]
    notes = [
        "免费体验版不能一次改为永久，也不支持自动续费；单次只能续费 6 个月，且只能在到期前 1 个月内操作。",
        "本次续期窗口约为 2027-02-25 至 2027-03-25；续期操作不收费。",
        "不要点击「升级为付费套餐」「转为按量计费」或「加购资源包」；免费环境升级为付费后不支持降回免费。",
        "续期前请确认腾讯云账号没有欠费（此前 CLS 曾提示欠费 0.28 元）；欠费会限制续费和变配，请提前结清并确认没有其他按量计费资源。",
        "如果到期未续费：环境会停服并进入 15 天隔离期（约至 2027-04-09）；隔离期内仍未续费将销毁环境，数据不可恢复。",
        "续期成功后后台登录地址和云函数接口保持不变，无需修改代码或重新部署。",
        "本提醒从 2027-02-25 起每天 09:00 发送，续期完成后按链接登记即可停止。",
    ]

    lines = []
    if is_test:
        lines.append("这是一封续期提醒邮件的通道测试邮件；正式提醒将从 2027-02-25 起每天 09:00 发送，直至登记续期完成。")
        lines.append("")
    lines.append(f"提醒：农情观察数据维护后台使用的腾讯云 CloudBase 免费体验版环境（{status}）。")
    lines.append(f"环境 ID：{ENV_ID}")
    lines.append(f"云函数：{FUNCTION_NAME}")
    lines.append(f"当前到期时间：{EXPIRY}")
    lines.append("建议尽早续期：2027-02-25 至 2027-03-25 为免费续期窗口。")
    lines.append("")
    lines.append("一、手动续期方法")
    for i, item in enumerate(steps, 1):
        lines.append(f"{i}. {item}")
    lines.append("")
    lines.append("二、注意事项")
    for item in notes:
        lines.append(f"- {item}")
    lines.append("")
    lines.append(f"续期完成后点此登记并停止每日提醒：{stop_issue_url()}")
    lines.append(f"控制台入口：{CONSOLE_URL}")
    lines.append("")
    lines.append("—— 农情观察自动提醒（发送至 827854962@qq.com）")
    text = "\n".join(lines)

    step_html = "".join(f"<li>{html.escape(s)}</li>" for s in steps)
    note_html = "".join(f"<li>{html.escape(s)}</li>" for s in notes)
    stop_url = stop_issue_url()
    prefix = "<p style='color:#b45309'>这是一封续期提醒邮件的通道测试邮件；正式提醒将从 2027-02-25 起每天 09:00 发送，直至登记续期完成。</p>" if is_test else ""
    html_body = f"""<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Microsoft YaHei',Arial,sans-serif;line-height:1.7;color:#1f2937;max-width:760px;margin:0 auto;padding:18px">
<h2 style="color:#0f766e;margin:0 0 12px">CloudBase 免费环境续期每日提醒</h2>
{prefix}
<p>农情观察数据维护后台使用的腾讯云 CloudBase 免费体验版环境：<b>{status}</b>，请及时手动续期。</p>
<table cellpadding="8" cellspacing="0" style="border-collapse:collapse;width:100%;background:#f0fdfa;margin:12px 0">
<tr><td style="border:1px solid #99f6e4;width:160px"><b>环境 ID</b></td><td style="border:1px solid #99f6e4">{ENV_ID}</td></tr>
<tr><td style="border:1px solid #99f6e4"><b>云函数</b></td><td style="border:1px solid #99f6e4">{FUNCTION_NAME}</td></tr>
<tr><td style="border:1px solid #99f6e4"><b>当前到期时间</b></td><td style="border:1px solid #99f6e4">{EXPIRY}</td></tr>
<tr><td style="border:1px solid #99f6e4"><b>建议续期窗口</b></td><td style="border:1px solid #99f6e4">2027-02-25 至 2027-03-25</td></tr>
</table>
<h3 style="color:#0f766e">一、手动续期方法</h3>
<ol>{step_html}</ol>
<h3 style="color:#0f766e">二、注意事项</h3>
<ul>{note_html}</ul>
<p style="margin:18px 0"><a href="{html.escape(stop_url)}" style="display:inline-block;background:#0f766e;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">我已续期，停止每日提醒</a></p>
<p>控制台入口：<a href="{CONSOLE_URL}">{CONSOLE_URL}</a></p>
<hr style="border:0;border-top:1px solid #e5e7eb;margin:18px 0">
<p style="color:#6b7280;font-size:13px">—— 农情观察自动提醒（发送至 827854962@qq.com）</p>
</body></html>"""
    return subject, text, html_body


def main() -> int:
    now = now_cst()
    d = now.date()
    test_now = os.environ.get("TEST_NOW", "").strip().lower() in ("1", "true", "yes", "on")
    if not test_now:
        if not (REMIND_START <= d <= REMIND_END):
            print(f"[skip] 当前日期 {d.isoformat()} 不在每日提醒窗口 {REMIND_START} ~ {REMIND_END}，跳过发送。")
            return 0
        if has_stop_issue():
            print(f"[skip] 已发现「{STOP_TITLE}」登记 Issue，视为续期完成，停止每日提醒。")
            return 0

    account = os.environ.get("QQ_MAIL_ACCOUNT", "").strip()
    auth_code = os.environ.get("QQ_MAIL_AUTH_CODE", "").strip()
    recipient = os.environ.get("REMIND_TO", "827854962@qq.com").strip()
    if not account or not auth_code:
        raise RuntimeError("缺少 QQ_MAIL_ACCOUNT 或 QQ_MAIL_AUTH_CODE Secrets")
    if not recipient:
        raise RuntimeError("缺少提醒收件邮箱 REMIND_TO")

    subject, text, html_body = build_content(now, test_now)
    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = formataddr(("农情观察", account))
    msg["To"] = recipient
    msg["Date"] = formatdate(localtime=False)
    msg["Message-ID"] = make_msgid(domain="qq.com")
    msg.set_content(text, subtype="plain", charset="utf-8")
    msg.add_alternative(html_body, subtype="html", charset="utf-8")

    ctx = ssl.create_default_context()
    with smtplib.SMTP_SSL("smtp.qq.com", 465, timeout=30, context=ctx) as server:
        server.login(account, auth_code)
        server.send_message(msg, from_addr=account, to_addrs=[recipient])
    print(f"[sent] {now.strftime('%Y-%m-%d %H:%M:%S')} 已发送续期提醒邮件至 {recipient}（测试={test_now}）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
