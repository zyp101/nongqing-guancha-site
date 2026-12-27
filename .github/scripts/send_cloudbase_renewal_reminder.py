#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""农情观察 · 腾讯云 CloudBase 免费环境续期提醒邮件。

仅在 2027-02-25 与 2027-03-20（北京时间）发送提醒；
workflow_dispatch 传 test_now=true 时可立即发送一封配置测试邮件。
"""
from __future__ import annotations

import html
import os
import smtplib
import ssl
import sys
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from email.utils import formataddr, formatdate, make_msgid

CST = timezone(timedelta(hours=8))
TARGET_DATES = {"2027-02-25", "2027-03-20"}
ENV_ID = "cloud1-d5g3eh9oybd981523"
FUNCTION_NAME = "nq-admin-api"
EXPIRY = "2027-03-25 23:59:59"
RENEW_WINDOW = "2027-02-25 至 2027-03-25"
CONSOLE_URL = "https://console.cloud.tencent.com/tcb"


def now_cst() -> datetime:
    return datetime.now(CST)


def build_content(now: datetime, is_test: bool):
    date_label = "2027-02-25（续期窗口开始）" if now.date().isoformat() == "2027-02-25" else "2027-03-20（到期前备用提醒）"
    if is_test:
        subject = "【配置测试】【农情观察】CloudBase 免费环境续期提醒"
    else:
        subject = f"【农情观察】CloudBase 免费环境续期提醒（{date_label}，{EXPIRY} 到期）"

    steps = [
        "登录腾讯云控制台，进入「云开发 CloudBase」控制台。",
        f"选择环境 ID：{ENV_ID}（后台云函数：{FUNCTION_NAME}）。",
        "打开环境概览 / 套餐与计费 / 续费入口，找到免费体验版环境的「续费」或「续期」按钮。",
        "选择免费续期 6 个月，确认订单金额为 0 元后提交。",
        "续期成功后回到环境概览，确认新的到期时间已更新（预计顺延至 2027-09-25）。",
    ]
    notes = [
        "免费体验版不能一次改为永久，也不支持自动续费；单次只能续费 6 个月，且只能在到期前 1 个月内操作。",
        "本次续期窗口约为 2027-02-25 至 2027-03-25；续期操作不收费。",
        f"不要点击「升级为付费套餐」「转为按量计费」或「加购资源包」；免费环境升级为付费后不支持降回免费。",
        "续期前请确认腾讯云账号没有欠费（此前 CLS 曾提示欠费 0.28 元）；欠费会限制续费和变配，请提前结清并确认没有其他按量计费资源。",
        "如果到期未续费：环境会停服并进入 15 天隔离期；隔离期内仍未续费将销毁环境，数据不可恢复。",
        "续期成功后后台登录地址和云函数接口保持不变，无需修改代码或重新部署。",
    ]

    lines = []
    if is_test:
        lines.append("这是一封续期提醒邮件的通道测试邮件，正式提醒将在 2027-02-25 和 2027-03-20 发送。")
        lines.append("")
    lines.append("提醒：农情观察数据维护后台使用的腾讯云 CloudBase 免费体验版环境即将到期。")
    lines.append(f"环境 ID：{ENV_ID}")
    lines.append(f"云函数：{FUNCTION_NAME}")
    lines.append(f"当前到期时间：{EXPIRY}")
    lines.append(f"建议续期窗口：{RENEW_WINDOW}")
    lines.append("")
    lines.append("一、手动续期方法")
    for i, item in enumerate(steps, 1):
        lines.append(f"{i}. {item}")
    lines.append("")
    lines.append("二、注意事项")
    for item in notes:
        lines.append(f"- {item}")
    lines.append("")
    lines.append(f"控制台入口：{CONSOLE_URL}")
    lines.append("")
    lines.append("—— 农情观察自动提醒（发送至 827854962@qq.com）")
    text = "\n".join(lines)

    step_html = "".join(f"<li>{html.escape(s)}</li>" for s in steps)
    note_html = "".join(f"<li>{html.escape(s)}</li>" for s in notes)
    prefix = "<p style='color:#b45309'>这是一封续期提醒邮件的通道测试邮件；正式提醒将在 2027-02-25 和 2027-03-20 发送。</p>" if is_test else ""
    html_body = f"""<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Microsoft YaHei',Arial,sans-serif;line-height:1.7;color:#1f2937;max-width:760px;margin:0 auto;padding:18px">
<h2 style="color:#0f766e;margin:0 0 12px">CloudBase 免费环境续期提醒</h2>
{prefix}
<p>农情观察数据维护后台使用的腾讯云 CloudBase 免费体验版环境即将到期，请及时手动续期。</p>
<table cellpadding="8" cellspacing="0" style="border-collapse:collapse;width:100%;background:#f0fdfa;margin:12px 0">
<tr><td style="border:1px solid #99f6e4;width:160px"><b>环境 ID</b></td><td style="border:1px solid #99f6e4">{ENV_ID}</td></tr>
<tr><td style="border:1px solid #99f6e4"><b>云函数</b></td><td style="border:1px solid #99f6e4">{FUNCTION_NAME}</td></tr>
<tr><td style="border:1px solid #99f6e4"><b>当前到期时间</b></td><td style="border:1px solid #99f6e4">{EXPIRY}</td></tr>
<tr><td style="border:1px solid #99f6e4"><b>建议续期窗口</b></td><td style="border:1px solid #99f6e4">{RENEW_WINDOW}</td></tr>
</table>
<h3 style="color:#0f766e">一、手动续期方法</h3>
<ol>{step_html}</ol>
<h3 style="color:#0f766e">二、注意事项</h3>
<ul>{note_html}</ul>
<p>控制台入口：<a href="{CONSOLE_URL}">{CONSOLE_URL}</a></p>
<hr style="border:0;border-top:1px solid #e5e7eb;margin:18px 0">
<p style="color:#6b7280;font-size:13px">—— 农情观察自动提醒（发送至 827854962@qq.com）</p>
</body></html>"""
    return subject, text, html_body


def main() -> int:
    now = now_cst()
    test_now = os.environ.get("TEST_NOW", "").strip().lower() in ("1", "true", "yes", "on")
    if not test_now and now.date().isoformat() not in TARGET_DATES:
        print(f"[skip] 当前日期 {now.date().isoformat()} 不在提醒日期 {sorted(TARGET_DATES)}，跳过发送。")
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
    print(f"[sent] {now.strftime('%Y-%m-%d %H:%M:%S %Z')} 已发送续期提醒邮件至 {recipient}（测试={test_now}）")
    return 0


if __name__ == "__main__":
    sys.exit(main())