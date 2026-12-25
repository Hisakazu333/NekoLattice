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


if __name__ == "__main__":
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        check_send(browser)
        check_bundle(browser)
        check_history(browser)
        browser.close()
