"""Offline regressions for text copy and remote editing. No system clipboard or real peers."""
from playwright.sync_api import expect, sync_playwright
from check_desktop import button, setup, side, verify


def check_text_copy(browser):
    page, errors = setup(browser, 940, 640, init="""
        const note = fixture.data.list_transfers[1];
        Object.assign(note, {root_name:"received.TXT", received_paths:["/Example/received.TXT"],
                            total_bytes:12, transferred_bytes:12});
        fixture.clipboard = [];
        fixture.reads = [];
        Object.defineProperty(navigator, "clipboard", {value: {
            writeText: async value => fixture.clipboard.push(value)
        }});
        fixture.handlers.read_received_text = ({transferId}) => {
            fixture.reads.push(transferId);
            if (fixture.refuseRead) throw new Error("文本超过 2 MB 上限");
            return "First\\nSecond";
        };
        localStorage.setItem("nekodrop.textSnippetAutoCopy", "1");
    """)
    page.keyboard.press("Meta+3")
    item = page.get_by_text("received.TXT", exact=True).first
    item.wait_for()
    assert page.evaluate("fixture.reads") == []
    item.click(button="right")
    copy = page.get_by_role("menuitem", name="复制文本到剪贴板")
    copy.click()
    expect(page.get_by_text("文本已复制到剪贴板", exact=True)).to_be_visible()
    assert page.evaluate("fixture.reads") == ["record-1"]
    assert page.evaluate("fixture.clipboard") == ["First\nSecond"]
    page.evaluate("fixture.refuseRead = true")
    item.click(button="right")
    copy.click()
    expect(page.get_by_text("文本超过 2 MB 上限", exact=True)).to_be_visible()
    assert page.evaluate("fixture.clipboard") == ["First\nSecond"]
    page.evaluate("""() => {
        fixture.refuseRead=false;
        const now = Date.now();
        fixture.data.list_transfers.unshift({...fixture.data.list_transfers[1],
            id:"new",created_at_ms:now,updated_at_ms:now,root_name:"new.txt"});
        fixture.handlers.read_received_text = ({transferId}) => {
            fixture.reads.push(transferId);
            return "New note";
        };
    }""")
    page.wait_for_function("fixture.clipboard.includes('New note')", timeout=9000)
    assert page.evaluate("fixture.reads") == ["record-1", "record-1", "new"]
    assert page.evaluate("fixture.clipboard") == ["First\nSecond", "New note"]
    verify(page, errors)


WORKSPACE = """
    Object.assign(fixture.data.remote_access_get_workspace, {root_label:"Team",level:"read_write"});
    const entry = {name:"Draft.md", path:"Draft.md", is_directory:false, is_file:true, is_symlink:false,
                   size:8, modified_at_ms:Date.now()};
    fixture.data.remote_access_list_directory={path:".", entries:[entry], truncated:false};
    fixture.data.remote_access_read_file={path:"Draft.md",version:"v1",content:"Original",size:8};
    fixture.writes=[];
    fixture.handlers.remote_access_write_file = args => {
        fixture.writes.push(args);
        if (fixture.fail) throw new Error(fixture.fail);
        return "v3";
    };
"""


def check_workspace(browser):
    page, errors = setup(browser, 1120, 740, "dark", init=WORKSPACE)
    side(page, "Team")
    editor = page.get_by_label("编辑「Draft.md」", exact=True)
    expect(editor).to_have_value("Original")
    draft = "A change waiting to be saved"
    editor.fill(draft)
    page.evaluate('fixture.fail = "连接中断"')
    editor.press("Meta+s")
    expect(button(page, "再保存一次")).to_be_enabled()
    expect(editor).to_have_value(draft)
    assert page.evaluate("fixture.writes[0].expectedSha256") == "v1"
    page.evaluate("""() => {
        fixture.data.remote_access_read_file = {path:"Draft.md",version:"v2",content:"Changed",size:7};
        fixture.fail = "文件已在对方电脑上更改，请核对后再保存";
    }""")
    button(page, "再保存一次").click()
    confirm = page.get_by_role("alertdialog", name="有冲突")
    expect(confirm).to_be_visible()
    expect(editor).to_have_value(draft)
    button(confirm, "继续编辑").click()
    expect(editor).to_be_editable()
    expect(editor).to_have_value(draft)
    editor.press("Meta+s")
    expect(confirm).to_be_visible()
    page.evaluate("fixture.fail = null")
    button(confirm, "覆盖对方版本").click()
    expect(confirm).to_have_count(0)
    expect(button(page, "保存")).to_have_count(0)
    expect(button(page, "下载到这台电脑")).to_be_enabled()
    assert page.evaluate("fixture.writes.map(row => row.expectedSha256)") == ["v1", "v1", "v1", "v2"]
    assert page.evaluate("fixture.writes.at(-1).content") == draft
    expect(editor).to_have_value(draft)
    verify(page, errors)


def check_read_only(browser):
    page, errors = setup(browser, 940, 640, init=WORKSPACE + """
        fixture.data.remote_access_get_workspace.level="read";
    """)
    side(page, "Team")
    editor = page.get_by_label("查看「Draft.md」", exact=True)
    expect(editor).to_have_value("Original")
    expect(editor).not_to_be_editable()
    expect(button(page, "保存")).to_have_count(0)
    editor.press("Control+s")
    assert not page.evaluate("fixture.writes")
    verify(page, errors)


if __name__ == "__main__":
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        check_workspace(browser)
        check_read_only(browser)
        check_text_copy(browser)
