"""After npm run build, run python3 apps/desktop/test/browser/check_desktop.py with Playwright and Chrome."""
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1] / "dist"
HOST = "127.0.0.1:42171"


def offline(route):
    url = urlparse(route.request.url)
    path = (ROOT / (url.path.lstrip("/") or "index.html")).resolve()
    if url.netloc == HOST and ROOT in path.parents and path.is_file():
        route.fulfill(path=str(path))
    elif url.hostname == "api.github.com":
        route.fulfill(json={"tag_name": "v0.2.0", "html_url": "https://github.com/Hisakazu333/NekoLattice/releases"})
    else:
        route.abort()


def setup(browser, width=1120, height=740, theme="light", locale="zh-CN", init=""):
    ctx = browser.new_context(viewport={"width": width, "height": height}, locale=locale, color_scheme=theme,
                              service_workers="block", reduced_motion="reduce" if theme == "dark" else "no-preference")
    ctx.route("**/*", offline)
    ctx.add_init_script((HERE / "desktop-fixture.js").read_text() + init)
    page = ctx.new_page()
    page.set_default_timeout(4200)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("console", lambda log: errors.append(log.text) if log.type == "error" else None)
    page.goto("http://" + HOST, wait_until="domcontentloaded")
    page.locator(".side-item").filter(has_text="MacBook").first.wait_for()
    page.locator(".week-stats").first.wait_for()
    return page, errors


def verify(page, errors):
    assert page.evaluate("fixture.unhandled") == [], page.evaluate("fixture.unhandled")
    assert not errors, errors
    page.context.close()


def button(page, name):
    return page.get_by_role("button", name=name, exact=True).first


def side(page, name):
    page.locator(".side-item").filter(has_text=name).first.click()


def paste(page, text):
    page.evaluate("""text => {
        const data = new DataTransfer();
        data.setData("text/plain", text);
        document.body.dispatchEvent(new ClipboardEvent("paste", {clipboardData: data, bubbles: true, cancelable: true}));
    }""", text)


def calls(page):
    return page.evaluate("fixture.ops.filter(([cmd])=>!cmd.startsWith('select_'))")


def check_send(browser):
    page, errors = setup(browser)
    side(page, "Studio")
    button(page, "选择文件…").wait_for()
    paste(page, "先别发")
    note = page.get_by_label("输入或粘贴文字")
    expect(note).to_have_value("先别发")
    assert not calls(page)
    button(page, "取消").click()
    assert not calls(page)
    button(page, "选择文件…").click()
    expect(page.get_by_text("提案.pdf", exact=True)).to_be_visible()
    button(page, "文件夹").click()
    note.fill("说明文字")
    button(page, "文件").click()
    expect(page.get_by_role("listitem")).to_have_count(2)
    page.keyboard.press("Escape")
    side(page, "记录")
    assert not calls(page)
    button(page, "草稿").click()
    expect(note).to_have_value("说明文字")
    expect(page.get_by_role("listitem")).to_have_count(2)
    button(page, "用收件码").click()
    field = page.get_by_label("对方的收件码")
    field.fill("192.0.2.30:45821")
    button(page, "在附近").click()
    expect(page.locator(".recipient[aria-pressed=true]")).to_contain_text("Studio")
    button(page, "用收件码").click()
    expect(field).to_have_value("192.0.2.30:45821")
    send = page.locator(".draft-submit .btn--primary")
    expect(send).to_be_enabled()
    assert not calls(page)
    note.press("Meta+Enter")
    page.wait_for_function("fixture.ops.some(x => x[0]=='send_paths_to_code')")
    stage, request = calls(page)
    assert stage == ["stage_text_snippet", {"text": "说明文字"}]
    assert request == ["send_paths_to_code", {"connectionCode": "192.0.2.30:45821",
                       "paths": ["/Example/备注.txt", "/Example/提案.pdf", "/Example/素材"]}]
    verify(page, errors)


def check_bundle(browser):
    page, errors = setup(browser)
    side(page, "Studio")
    page.keyboard.press("Meta+n")
    box = page.locator("dialog")
    button(box, "文件").click()
    box.locator("textarea").fill("设计说明")
    button(box, "资料包").click()
    expect(button(box, "加入发送清单")).to_be_disabled()
    button(box, "选择来源目录").click()
    expect(box.get_by_label("名称", exact=True)).to_have_value("文档")
    box.get_by_label("名称", exact=True).fill("草图")
    box.get_by_label("来源应用").fill("设计组")
    button(box, "加入发送清单").click()
    expect(box.get_by_role("listitem")).to_have_count(2)
    expect(box.locator("textarea")).to_have_value("设计说明")
    expect(box).to_contain_text("共 2 批")
    assert calls(page) == [["create_manual_bundle", {"request": {
        "source_path": "/Example/文档", "bundle_type": "workspace",
        "display_name": "草图", "source_app": "设计组"}}]]
    # Fail the second batch only. Restoring the draft must not resend the first one.
    page.evaluate("""() => {
      fixture.handlers.send_paths_to_device = ({paths}) => {
        if (paths[0].endsWith('.bundle')) {
          delete fixture.handlers.send_paths_to_device;
          throw Error("连接中断");
        }
        return {file_count: 2};
      };
    }""")
    box.locator(".draft-submit .btn--primary").click()
    button(page, "草稿").click()
    expect(box.get_by_role("listitem")).to_have_count(1)
    expect(box).to_contain_text("草图")
    expect(box.locator("textarea")).to_have_value("")
    requests = calls(page)[1:]
    assert [r[0] for r in requests] == ["stage_text_snippet", "send_paths_to_device", "send_paths_to_device"]
    assert requests[1][1]["paths"] == ["/Example/备注.txt", "/Example/提案.pdf"]
    assert requests[2][1]["paths"] == ["/Example/草图.bundle"]
    assert requests[1][1]["enqueuedAtMs"] == requests[2][1]["enqueuedAtMs"]
    assert requests[1][1]["expectedFingerprint"] == "1234567890abcdef" * 4
    box.locator(".draft-submit .btn--primary").click()
    page.wait_for_function("fixture.ops.filter(x => x[0]=='send_paths_to_device').length===3")
    assert calls(page)[-1][1]["paths"] == ["/Example/草图.bundle"]
    assert len(calls(page)) == 5
    verify(page, errors)


def check_history(browser):
    page, errors = setup(browser)
    # Clicking a file and opening its directory must dispatch different actions.
    recent = page.locator("#content")
    button(recent, "打开文件").click()
    dialog = page.get_by_role("dialog")
    expect(dialog).to_contain_text("/Example/Inbox/封面.png")
    expect(button(dialog, "取消")).to_be_focused()
    page.keyboard.press("Escape")
    expect(dialog).to_have_count(0)
    assert not calls(page)
    button(recent, "打开文件夹").click()
    page.keyboard.press("Meta+3")
    stats = page.locator(".log-stats")
    expect(stats.locator("b")).to_have_text(["2", "1", "3.0 MB"])
    button(page, "收到").click()
    expect(stats.locator("b")).to_have_text(["1", "0", "2.0 MB"])
    expect(button(page, "清空记录")).to_have_count(0)
    page.get_by_text("封面.png", exact=True).first.click(button="right")
    page.get_by_role("menuitem", name="打开文件", exact=True).click()
    button(dialog, "打开文件").click()
    assert calls(page) == [["open_transfer_location", {"transferId": "record-1"}],
                           ["open_path", {"path": "/Example/Inbox/封面.png"}]]
    button(page, "发出").click()
    expect(stats.locator("b")).to_have_text(["1", "1", "1.0 MB"])
    search = page.get_by_label("搜索记录")
    search.fill("zip")
    expect(stats.locator("b")).to_have_text(["0", "1", "0 B"])
    search.fill("")
    button(page, "全部").click()
    button(page, "清空记录").click()
    expect(dialog).to_have_accessible_name("清空 3 条传输记录？")
    button(dialog, "取消").click()
    assert len(calls(page)) == 2
    button(page, "清空记录").click()
    # While confirmation is open, a new record may arrive.
    page.evaluate("""() => {
      const rows=fixture.data.list_transfers;
      rows.unshift({...rows[0],id:'late',root_name:'late.pdf'});
    }""")
    button(dialog, "清空记录").click()
    expect(page.get_by_text("late.pdf", exact=True)).to_be_visible()
    assert calls(page)[-1] == ["clear_transfer_history", {"transferIds": ["record-0", "record-1", "record-2"]}]
    verify(page, errors)


def check_draft_recovery(browser):
    page, errors = setup(browser)
    paste(page, "Home note")
    box = page.locator("dialog")
    expect(box.locator("textarea")).to_have_value("Home note")
    expect(box.locator(".draft-submit .btn--primary")).to_be_disabled()
    page.keyboard.press("Escape")
    side(page, "Studio")
    paste(page, "Device note")
    button(box, "继续编辑").click()
    expect(box.locator("textarea")).to_have_value("Home note")
    page.keyboard.press("Escape")
    paste(page, "Device note")
    button(box, "丢弃并新建").click()
    expect(box.locator("textarea")).to_have_value("Device note")
    expect(box.locator(".recipient[aria-pressed=true]")).to_contain_text("Studio")
    page.evaluate("""() => {
        fixture.handlers.create_transfer_plan=()=>{throw Error("文件不存在")};
    }""")
    button(box, "文件").click()
    expect(button(box, "重试")).to_be_enabled()
    box.locator("textarea").press("Control+Enter")
    assert not calls(page)
    page.evaluate("delete fixture.handlers.create_transfer_plan")
    button(box, "重试").click()
    expect(box.locator(".draft-submit .btn--primary")).to_be_enabled()
    button(box, "移除 提案.pdf").click()
    expect(box.get_by_role("listitem")).to_have_count(0)
    # A failed transfer finishing in the background must not overwrite a newer draft.
    page.evaluate("""() => {
        fixture.handlers.send_paths_to_device=()=>new Promise((_,reject)=>{
            fixture.fail=()=>reject(Error('连接中断'));
        });
    }""")
    box.locator("textarea").press("Control+Enter")
    page.wait_for_function("typeof fixture.fail==='function'")
    page.keyboard.press("Meta+n")
    box.locator("textarea").fill("Second note")
    page.evaluate("fixture.fail()")
    expect(box.get_by_text("连接中断", exact=True)).to_be_visible()
    expect(box.locator("textarea")).to_have_value("Second note")
    box.get_by_role("button", name="切换草稿").click()
    expect(box.locator("textarea")).to_have_value("Device note")
    box.get_by_role("button", name="切换草稿").click()
    expect(box.locator("textarea")).to_have_value("Second note")
    button(box, "取消").click()
    button(page, "草稿").click()
    expect(box.locator("textarea")).to_have_value("Device note")
    button(box, "取消").click()
    assert [r[0] for r in calls(page)] == ["stage_text_snippet", "send_paths_to_device"]
    verify(page, errors)


def check_navigation(browser):
    page, errors = setup(browser, 1440, 900)
    page.keyboard.press("Meta+Backslash")
    panel = page.locator("#inbox-panel")
    expect(panel).to_contain_text("192.0.2.10:45821")
    expect(panel).to_contain_text("发送限速")
    copy = panel.get_by_role("switch", name="收到文字时复制到剪贴板")
    was_on = copy.get_attribute("aria-checked")
    copy.click()
    expect(copy).not_to_have_attribute("aria-checked", was_on)
    button(page, "筛选设备").click()
    search = page.locator(".device-filter")
    search.fill("Unknown")
    expect(page.locator(".side-no-match")).to_be_visible()
    search.fill("192.0.2.20")
    search.press("Enter")
    expect(page.locator(".route-line")).to_be_visible()
    expect(page.locator(".route-address")).to_contain_text("192.0.2.20:45821")
    expect(panel).to_be_visible()
    assert page.locator("#content").bounding_box()["width"] < 1000
    assert page.locator(".route-seg i").count() == 0
    page.keyboard.press("Meta+2")
    expect(page.locator(".device-pin-row")).to_contain_text("Studio")
    expect(panel).to_have_count(0)
    paste(page, "Settings must not start a draft")
    expect(page.locator(".send-dialog")).to_have_count(0)
    page.keyboard.press("Escape")
    expect(panel).to_be_visible()
    page.keyboard.press("Meta+4")
    expect(page.locator(".tb-title")).to_contain_text("远程工作区")
    page.keyboard.press("Meta+5")
    expect(page.locator(".shortcut-list")).to_be_visible()
    page.keyboard.press("Escape")
    page.keyboard.press("Control+Backslash")
    expect(panel).to_have_count(0)
    page.keyboard.press("Meta+k")
    page.locator(".pal-in input").fill("快捷键")
    page.keyboard.press("Enter")
    expect(page.locator(".shortcut-list[open]")).to_contain_text("Enter")
    page.keyboard.press("Escape")
    page.keyboard.press("Control+1")
    expect(page.locator(".draft-target")).to_be_visible()
    page.keyboard.press("Escape")
    assert not calls(page)
    verify(page, errors)


def check_code_and_package(browser):
    page, errors = setup(browser, 940, 640, "dark")
    side(page, "配对新设备")
    button(page, "用收件码").click()
    page.locator(".gd-code").fill("192.0.2.30:45821")
    button(page, "发送文字…").click()
    box = page.locator("dialog")
    expect(box.locator(".picked-code input")).to_have_value("192.0.2.30:45821")
    box.locator("textarea").fill("Only a note")
    assert not calls(page)
    box.locator(".draft-submit .btn--primary").click()
    page.locator(".gd-stage.is-done").wait_for()
    assert calls(page) == [["stage_text_snippet", {"text": "Only a note"}],
                           ["send_paths_to_code", {"connectionCode": "192.0.2.30:45821",
                                                   "paths": ["/Example/备注.txt"]}]]
    side(page, "Studio")
    button(page, "更多发送方式").click()
    page.get_by_role("menuitem", name="打包成资料包发送…").click()
    button(box, "选择来源目录").click()
    button(box, "打包并发送").click()
    page.wait_for_function("fixture.ops.some(([cmd])=>cmd==='send_paths_to_device')")
    assert calls(page)[-1][1]["paths"] == ["/Example/文档.bundle"]
    assert calls(page)[-1][1]["deviceId"] == "studio"
    verify(page, errors)


def check_approvals(browser):
    page, errors = setup(browser, init="""
      Object.assign(fixture.data.get_remote_access_host_status, {
        enabled:true, listening:true, shared_root:'/Example/Art', shared_root_label:'Art',
        grants:[{device_id:'studio',level:'read',lifetime:'session'}]
      });
      fixture.data.list_nearby_devices=[];
    """)
    switch = page.get_by_role("switch", name="允许访问申请")
    expect(switch).to_be_checked()
    switch.click()
    expect(page.locator("dialog")).to_contain_text("原有授权会立即失效")
    page.keyboard.press("Escape")
    expect(switch).to_be_checked()
    assert not calls(page)
    switch.click()
    button(page, "关闭共享").click()
    expect(switch).not_to_be_checked()
    switch.click()
    expect(switch).to_be_checked()
    assert calls(page) == [["set_remote_access_enabled", {"enabled": False}],
                           ["set_remote_access_enabled", {"enabled": True}]]
    assert page.evaluate("fixture.data.get_remote_access_host_status.grants") == []
    side(page, "Studio")
    expect(page.locator(".drop")).not_to_have_attribute("data-device-drop-id", "studio")
    paste(page, "Offline")
    expect(page.locator("dialog")).to_have_count(0)
    button(page, "尝试上次地址").click()
    expect(page.locator("dialog")).to_contain_text("192.0.2.20:45821")
    page.locator("dialog textarea").fill("Send to this address")
    page.locator(".draft-submit .btn--primary").click()
    page.wait_for_function("fixture.ops.some(([cmd])=>cmd==='send_paths_to_device')")
    assert calls(page)[-1][1]["deviceId"] == "studio"
    assert calls(page)[-1][1]["expectedFingerprint"] == "1234567890abcdef" * 4
    verify(page, errors)


def check_receiving(browser):
    for theme in ("light", "dark"):
        page, errors = setup(browser, 940, 640, theme, init="""
          fixture.data.get_desktop_realtime_snapshot.receive_transfer_status={
            direction:'receive',phase:'transferring',root_name:'Archive.zip',
            receive:{id:1024,sender_device_id:'studio',sender_device_name:'Studio',host:'192.0.2.20'},
            file_count:1,file_index:1,current_file:'Archive.zip',bytes_transferred:256,total_bytes:512,
            progress:0.5,message:'',updated_at_ms:Date.now()
          };
        """)
        side(page, "Studio")
        packet = page.locator(".route-seg i.reverse")
        expect(packet).to_be_visible()
        assert packet.evaluate("node=>getComputedStyle(node).animationName") == (
            "route-pass" if theme == "light" else "none")
        expect(page.locator(".decide")).to_contain_text("Archive.zip")
        page.locator("#inbox-toggle").click()
        panel = page.locator("#inbox-panel")
        expect(panel).to_contain_text("Archive.zip")
        expect(panel).to_be_focused()
        page.keyboard.press("Escape")
        expect(panel).to_have_count(0)
        expect(page.locator("#inbox-toggle")).to_be_focused()
        page.keyboard.press("Control+3")
        expect(button(page, "清空记录")).to_be_disabled()
        verify(page, errors)


def check_layout(page, screen):
    """Look for clipped controls and untranslated UI. Paths in this fixture use Latin text."""
    issues = page.evaluate(r"""async () => {
        await document.fonts.ready;
        const issues = [];
        const checkText = !["zh-CN", "zh-TW", "ja"].includes(document.documentElement.lang);
        for (const el of document.querySelectorAll("body *")) {
            if (!el.clientWidth || !el.clientHeight ||
                el.closest("svg, script, style, .sr, template, [aria-hidden=true], select, textarea, input")) continue;
            const label = [...el.childNodes].filter(n => n.nodeType === Node.TEXT_NODE)
                .map(n => n.textContent).join("").trim();
            if (checkText && /[\u4e00-\u9fff]/.test(label)) issues.push("Chinese: " + label.slice(0, 32));
            // Single-line device names and history metadata intentionally use ellipses.
            if (el.scrollWidth > el.clientWidth + 3 && !el.matches(".label, .t, .m, .log-meta, .when")) {
                issues.push([el.className || el.tagName, el.scrollWidth - el.clientWidth, el.textContent.slice(0, 40)]);
            }
        }
        return issues;
    }""")
    assert not issues, (page.locator("html").get_attribute("lang"), screen, issues)


def check_languages(browser):
    init = """
        fixture.data.list_transfers.forEach((r,i) => {
            r.root_name = ["Overview.pdf", "Poster.png", "Notes.zip"][i];
            r.error_message = null;
        });
        fixture.data.remote_access_get_workspace.root_label = "Public";
        fixture.data.select_send_files = ["/Example/Overview.pdf"];
        fixture.data.select_send_folders = ["/Example/Images"];
        fixture.data.select_manual_bundle_source_dir = "/Example/Brand";
    """
    for i, locale in enumerate(["de", "ru", "fr", "es", "pt-BR", "ja", "ko", "en", "zh-CN", "zh-TW"]):
        start = "en" if locale == "zh-CN" else "zh-CN"
        page, errors = setup(browser, 940, 640, "dark" if i % 2 else "light", start, init)
        page.keyboard.press("Meta+5")
        page.locator('select:has(option[value="pt-BR"])').select_option(locale)
        expect(page.locator("html")).to_have_attribute("lang", locale)
        page.locator(".shortcut-list summary").click()
        check_layout(page, "shortcuts")
        page.reload(wait_until="domcontentloaded")
        page.locator(".week-stats").first.wait_for()
        expect(page.locator("html")).to_have_attribute("lang", locale)
        check_layout(page, "home")
        page.locator("#inbox-toggle").click()
        page.locator("#inbox-panel").wait_for()
        check_layout(page, "inbox")
        page.keyboard.press("Meta+Backslash")
        side(page, "Studio")
        page.locator(".route").wait_for()
        check_layout(page, "device")
        page.locator(".drop .btn--primary").click()
        page.locator("dialog textarea").fill("First draft")
        page.locator("dialog .draft-add button").nth(1).click()
        expect(page.get_by_role("listitem")).to_have_count(2)
        check_layout(page, "draft")
        page.locator("dialog .draft-add button").nth(2).click()
        page.locator(".bundle-editor .row button").first.click()
        expect(page.locator(".bundle-editor .btn--primary")).to_be_enabled()
        check_layout(page, "bundle")
        page.keyboard.press("Escape")
        page.locator(".draft-target .seg button").last.click()
        page.locator(".picked-code input").fill("192.0.2.11:43521")
        expect(page.locator(".draft-submit .btn--primary")).to_be_enabled()
        check_layout(page, "code")
        page.keyboard.press("Escape")
        page.keyboard.press("Meta+3")
        page.locator(".log-stats").wait_for()
        check_layout(page, "history")
        page.keyboard.press("Meta+2")
        page.locator(".device-pin-row").first.wait_for()
        check_layout(page, "pairing")
        assert not calls(page)
        verify(page, errors)


if __name__ == "__main__":
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        check_send(browser)
        check_bundle(browser)
        check_history(browser)
        check_draft_recovery(browser)
        check_navigation(browser)
        check_code_and_package(browser)
        check_approvals(browser)
        check_receiving(browser)
        check_languages(browser)
        browser.close()
