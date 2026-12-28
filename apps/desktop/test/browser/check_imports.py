"""Exercise import receipts with the offline desktop IPC fixture. No local files are opened."""
from playwright.sync_api import expect, sync_playwright
from check_desktop import button, check_layout, setup, verify

IMPORTS = """
    fixture.data.review_partials = { scope: "fixture", days: 0, items: [] };
    fixture.data.remote_access_get_workspace.root_label = "Public";
    fixture.data.list_transfers.forEach((row, i) => {
        row.root_name = "Report" + i + ".pdf";
        row.error_message = null;
    });
    const imported = {
        bundle_id: "art", display_name: "Pixel Studio", bundle_type: "workspace",
        staging_status: "imported", staging_path: "/Example/Stage/art",
        import_path: "/Example/Imports/art-2", total_bytes: 1024,
        import_id: "32100", imported_with_strategy: "rename", has_import_receipt: true,
        rollback_file_count: 2, can_rollback_now: true, can_request_rollback: true
    };
    fixture.data.list_staged_bundles = [imported, {
        ...imported, display_name: "Old export", bundle_id: "old", import_id: "12000",
        staging_path: "", import_path: "/Example/Imports/old", can_rollback_now: false,
        can_request_rollback: false, rollback_blocking_reason: "receipt_unverified"
    }];
    fixture.undos = [];
    fixture.handlers.rollback_imported_bundle = async ({request}) => {
        fixture.undos.push(request);
        imported.can_request_rollback = imported.can_rollback_now = false;
        if (fixture.edited) {
            imported.rollback_blocking_reason = "imported_file_modified";
            throw "资料包不能撤回: imported_file_modified";
        }
        imported.staging_status = "rolled_back";
        imported.rolled_back_file_count = 2;
        return structuredClone(imported);
    };
"""


def storage(browser, theme, locale, extra=""):
    page, errors = setup(browser, 940, 640, theme, "zh-CN", IMPORTS + extra)
    page.keyboard.press("Meta+5")
    panes = page.locator(".pref-item")
    panes.first.wait_for()
    index = panes.all_text_contents().index("存储与记录")
    if locale != "zh-CN":
        page.locator('select:has(option[value="pt-BR"])').select_option(locale)
        expect(page.locator("html")).to_have_attribute("lang", locale)
    panes.nth(index).click()
    group = page.locator(".group").filter(has_text="Pixel Studio")
    group.scroll_into_view_if_needed()
    return page, errors, group


PENDING = """
    fixture.data.list_staged_bundles.push({
        bundle_id: "docs", display_name: "Design notes", bundle_type: "workspace",
        staging_status: "saved", staging_path: "/Example/Stage/docs",
        import_allowed: true, can_import_now: false, import_conflict: true,
        import_conflict_count: 1, import_conflict_strategies: ["reject", "rename", "skip_conflicts"],
        file_count: 2, total_bytes: 735, source_app: "Studio"
    });
    fixture.deletions = [];
    fixture.handlers.delete_staged_bundle = ({bundleId}) => {
        fixture.deletions.push(bundleId);
        if (fixture.changed) throw "暂存内容已变化，未删除文件";
        fixture.data.list_staged_bundles = fixture.data.list_staged_bundles.filter(b => b.bundle_id !== bundleId);
        return !fixture.alreadyGone;
    };
    fixture.imports = [];
    fixture.handlers.import_staged_bundle = ({request}) => {
        fixture.imports.push(request);
        const bundle = fixture.data.list_staged_bundles.at(-1);
        const skipped = request.conflict_strategy === "skip_conflicts";
        Object.assign(bundle, {
            staging_status: "imported", has_import_receipt: true,
            imported_with_strategy: request.conflict_strategy,
            import_skipped_file_count: skipped ? 2 : 0,
            rollback_blocking_reason: skipped ? "no_imported_files" : null
        });
        return structuredClone(bundle);
    };
"""


def check_conflict_choices(browser):
    for strategy, choice in [("skip_conflicts", "跳过冲突导入"), ("rename", "重命名导入")]:
        page, errors = setup(browser, 1100, 720, "light", "zh-CN", IMPORTS + PENDING)
        page.locator(".side-item").filter(has_text="进行中").click()
        card = page.locator(".decide").filter(has_text="Design notes")
        expect(card.locator(".task-warn")).to_have_text("1 个同名文件")
        expect(card.locator(".task-detail")).to_be_hidden()
        card.locator(".task-toggle").click()
        expect(card).to_contain_text("有 1 个目标文件已存在")
        page.keyboard.press("Escape")
        expect(card.locator(".task-toggle")).to_be_focused()
        expect(button(card, "重命名导入")).to_be_enabled()
        expect(button(card, "跳过冲突导入")).to_be_enabled()
        check_layout(page, "conflict choices")
        button(card, choice).click()
        expect(card).to_have_count(0)
        assert page.evaluate("fixture.imports") == [
            {"bundle_id": "docs", "conflict_strategy": strategy}
        ]
        if strategy == "skip_conflicts":
            expect(page.locator("body")).to_contain_text("本次没有写入文件")
            expect(page.locator("body")).not_to_contain_text("已导入")
        else:
            expect(page.locator("body")).to_contain_text("已导入：Design notes")
        verify(page, errors)


def check_staging_delete(browser):
    page, errors = setup(browser, 1100, 740, "dark", "zh-CN", IMPORTS + PENDING)
    page.locator(".side-item").filter(has_text="进行中").click()
    card = page.locator(".decide").filter(has_text="Design notes")
    card.locator(".task-toggle").click()
    remove = button(card, "删除")
    remove.click()
    dialog = page.get_by_role("alertdialog")
    expect(dialog).to_contain_text("收件文件夹里的文件会保留")
    expect(button(dialog, "取消")).to_be_focused()
    page.keyboard.press("Escape")
    expect(remove).to_be_focused()
    assert not page.evaluate("fixture.deletions")
    remove.click()
    button(dialog, "删除").click()
    expect(card).to_have_count(0)
    assert page.evaluate("fixture.deletions") == ["docs"]
    assert not page.evaluate("fixture.imports")
    verify(page, errors)


def check_stale_staging(browser):
    page, errors = setup(browser, 940, 640, "light", "zh-CN", IMPORTS + PENDING)
    page.locator(".side-item").filter(has_text="进行中").click()
    card = page.locator(".decide").filter(has_text="Design notes")
    page.evaluate("fixture.changed = true")
    card.locator(".task-toggle").click()
    button(card, "删除").click()
    button(page.get_by_role("alertdialog"), "删除").click()
    expect(page.locator("body")).to_contain_text("暂存内容已变化，未删除文件")
    expect(button(card, "跳过冲突导入")).to_be_enabled()
    page.evaluate("fixture.changed = false; fixture.alreadyGone = true")
    button(card, "删除").click()
    button(page.get_by_role("alertdialog"), "删除").click()
    expect(card).to_have_count(0)
    expect(page.locator("body")).to_contain_text("暂存副本已不存在")
    expect(page.locator("body")).not_to_contain_text("已删除暂存资料包")
    verify(page, errors)


def check_confirmation(browser):
    page, errors, group = storage(browser, "light", "zh-CN")
    button(group, "打开暂存区").click()
    button(group, "打开导入区").click()
    assert page.evaluate("fixture.ops.filter(([c]) => c === 'open_path').map(([,a]) => a.path)") == [
        "/Example/Stage", "/Example/Imports"
    ]
    undo = button(group, "撤回导入")
    expect(group.get_by_role("button", name="撤回导入")).to_have_count(1)
    expect(group).to_contain_text("导入记录缺少校验信息")
    undo.click()
    dialog = page.get_by_role("alertdialog")
    expect(dialog).to_contain_text("Pixel Studio")
    expect(dialog).to_contain_text("2 个文件")
    expect(button(dialog, "取消")).to_be_focused()
    page.keyboard.press("Escape")
    expect(dialog).to_have_count(0)
    expect(undo).to_be_focused()
    page.keyboard.press("Enter")
    button(dialog, "取消").click()
    assert not page.evaluate("fixture.undos")
    undo.click()
    button(dialog, "撤回导入").click()
    expect(group).to_contain_text("已撤回 2 个导入文件")
    expect(undo).to_have_count(0)
    assert page.evaluate("fixture.undos") == [{"bundle_id": "art", "import_id": "32100"}]
    verify(page, errors)


def check_edit_during_confirmation(browser):
    page, errors, group = storage(browser, "dark", "en")
    button(group, "Undo import").click()
    dialog = page.get_by_role("alertdialog")
    page.evaluate("fixture.edited = true")
    button(dialog, "Undo import").click()
    expect(group).to_contain_text("Files changed")
    expect(button(group, "Undo import")).to_have_count(0)
    expect(page.locator("body")).not_to_contain_text("imported_file_modified")
    assert len(page.evaluate("fixture.undos")) == 1
    verify(page, errors)


def check_locales(browser):
    for i, locale in enumerate(["zh-CN", "zh-TW", "en", "ja", "ko", "es", "fr", "de", "pt-BR", "ru"]):
        page, errors, group = storage(browser, "dark" if i % 2 else "light", locale, PENDING)
        check_layout(page, "imports")
        jump = group.locator(".row").filter(has_text="Design notes").get_by_role("button")
        lines = jump.evaluate("""el => {
            const range = document.createRange();
            range.selectNodeContents(el);
            return new Set([...range.getClientRects()].map(r => Math.round(r.top))).size;
        }""")
        assert lines == 1, (locale, jump.inner_text(), "short button should fit")
        group.locator(".row").filter(has_text="Pixel Studio").get_by_role("button").click()
        expect(page.get_by_role("alertdialog")).to_be_visible()
        check_layout(page, "import confirmation")
        page.keyboard.press("Escape")
        assert not page.evaluate("fixture.undos")
        page.keyboard.press("Escape")
        page.set_viewport_size({"width": 1100, "height": 700})
        page.locator(".side-item").filter(has=page.locator(".badge")).click()
        card = page.locator(".decide").filter(has_text="Design notes")
        expect(card.locator(".actions .btn")).to_have_count(2)
        check_layout(page, "bundle conflict")
        card.locator(".task-toggle").click()
        check_layout(page, "expanded bundle conflict")
        card.locator(".decide-h .btn").click()
        expect(page.get_by_role("alertdialog")).to_be_visible()
        check_layout(page, "staging removal")
        page.keyboard.press("Escape")
        assert not page.evaluate("fixture.deletions")
        verify(page, errors)


if __name__ == "__main__":
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        check_conflict_choices(browser)
        check_staging_delete(browser)
        check_stale_staging(browser)
        check_confirmation(browser)
        check_edit_during_confirmation(browser)
        check_locales(browser)
