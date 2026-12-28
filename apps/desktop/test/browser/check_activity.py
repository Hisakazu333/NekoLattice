"""Check the desktop activity list and device layout with isolated IPC responses."""
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from check_desktop import button, check_layout, setup, side, verify
from check_imports import PENDING


OFFER = """
    const live = fixture.data.get_desktop_realtime_snapshot;
    const fp = fixture.data.list_trusted_devices[0].public_key_fingerprint;
    const files = ["Export.zip", "Report.pdf", "Notes.md"].map((manifest_path, i) => ({
        manifest_path, size: [46242365, 4280000, 19000][i]
    }));
    live.pending_receive_offer = {
        decision_id: 14, transfer_id: "docs", root_name: files[0].manifest_path,
        sender_device_id: "studio", sender_device_name: "Studio",
        security_mode: "authenticated_encrypted_session", sender_public_key_fingerprint: fp,
        files, file_count: files.length, total_bytes: files.reduce((n, f) => n + f.size, 0)
    };
    fixture.responses = [];
    fixture.handlers.respond_receive_offer = args => {
        fixture.responses.push(args);
        live.pending_receive_offer = null;
    };
    fixture.data.remote_access_get_workspace.root_label = "Public";
"""

AUTH = """
    const bridge = fixture.data.get_local_bridge_runtime_status;
    bridge.pending_authorization_client = "Editor";
    bridge.pending_authorization = {
        decision_id: 17, display_name: "Editor", client_id: "org.example.editor",
        scopes: ["bundle.send"], expires_at_ms: Date.now() + 300000
    };
    fixture.auth = [];
    fixture.handlers.confirm_local_bridge_authorization = args => {
        fixture.auth.push(args);
        if (args.authorizationCode !== "BAC-010") throw "授权码不匹配";
        bridge.pending_authorization = bridge.pending_authorization_client = null;
        return { display_name: "Editor" };
    };
"""

SENDING = """
    fixture.data.get_desktop_realtime_snapshot.send_transfer_status = {
        direction: "send", phase: "transferring", root_name: "Demo.mov",
        file_count: 1, file_index: 1, current_file: "Demo.mov", bytes_transferred: 1600000,
        total_bytes: 2000000, progress: 0.8, message: "", updated_at_ms: Date.now()
    };
"""

COPY = """
    const job = {
        id: "workspace-download", device_id: "studio", device_name: "Studio",
        root_label: "Public", grant_id: "1", name: "Archive.zip", upload: false,
        state: "running", phase: "transfer", total: 1024, bytes: 256, wait_until_ms: null, error: null
    };
    fixture.copies = [];
    fixture.data.workspace_copy_tasks = [job];
    fixture.handlers.control_workspace_copy = args => {
        fixture.copies.push(args);
        job.state = args.action === "pause" ? "paused" : "running";
        return true;
    };
"""

PAIR = """
    live.pending_pairing_request = {
        decision_id: 15, request_id: "pair", device_id: "peer", device_name: "Laptop",
        platform: "macos", host: "192.0.2.3", port: 45821, pairing_code: "A12-34C",
        public_key_fingerprint: fp
    };
    fixture.handlers.respond_pairing_request = args => {
        fixture.responses.push(args);
        live.pending_pairing_request = null;
    };
"""

ACTION = """
    fixture.data.list_local_bridge_pending_actions.actions = [{
        request_id: "report", action_kind: "bundle.send", client_id: "org.example.writer",
        client_display_name: "Writer", target_device_id: "studio", bundle_type: "workspace",
        bundle_root: "/Example/Reports", requested_at_ms: Date.now()
    }];
    fixture.handlers.respond_local_bridge_pending_action = args => {
        fixture.responses.push(args);
        fixture.data.list_local_bridge_pending_actions.actions = [];
        return {handled: true, accepted: args.accept, actions: []};
    };
"""


def settle(page):
    page.evaluate("""async () => {
        await document.fonts.ready;
        await Promise.all(document.getAnimations().filter(a => a.effect.getTiming().iterations !== Infinity)
          .map(a => a.finished.catch(() => {})));
    }""")


def check_rows(page, first_screen=False):
    """The two lists line up. Detail controls must not inflate the default rows."""
    settle(page)
    decisions, moving = [page.locator(name).bounding_box() for name in (".decide-grid", ".run-stack")]
    for key in ("x", "width"):
        assert abs(decisions[key] - moving[key]) <= 1, (decisions, moving)
    expect(page.locator(".task-toggle[aria-expanded=true]")).to_have_count(0)
    expect(page.locator(".task-detail:visible")).to_have_count(0)
    widths = page.locator(".task-head .btn").evaluate_all("els => els.map(e => e.offsetWidth)")
    assert widths and max(widths) < decisions["width"] / 2, widths
    if first_screen:
        assert page.locator(".content").evaluate("e => e.scrollHeight <= e.clientHeight + 1")
        sizes = page.locator(".task-head").evaluate_all("els => els.map(e => e.offsetHeight)")
        assert max(sizes) < 55, sizes
        bar = page.locator("#xferCard .bar").bounding_box()
        assert bar["width"] > moving["width"] * 0.65, bar
        expect(page.locator("#xferCard .thumb")).to_be_visible()


def check_mixed(browser):
    page, errors = setup(browser, 1240, 678, init=OFFER + AUTH + PENDING + SENDING + COPY)
    side(page, "进行中")
    expect(page.locator(".decide-grid > .card")).to_have_count(3)
    expect(page.locator(".run-stack > .card")).to_have_count(2)
    expect(page.locator(".section-title .count")).to_have_text(["3", "2"])
    check_rows(page, first_screen=True)

    offer = page.locator(".decide").filter(has_text="Export.zip")
    toggle = offer.locator(".task-toggle")
    toggle.press("Enter")
    expect(offer.locator(".file")).to_have_count(3)
    expect(offer.locator(".dest")).to_contain_text("Inbox")
    expect(offer.locator(".fp-groups bdi")).to_have_count(4)
    expect(offer.locator(".fp-copy")).to_be_visible()
    files = offer.locator(".files").bounding_box()
    fingerprint = offer.locator(".fp-groups").bounding_box()
    assert files["x"] + files["width"] < fingerprint["x"]
    assert fingerprint["y"] < files["y"] + files["height"]
    offer.locator(".fp-copy").press("Escape")
    expect(toggle).to_be_focused()
    expect(toggle).to_have_attribute("aria-expanded", "false")
    assert not page.evaluate("fixture.responses")

    auth = page.locator(".decide").filter(has_text="Editor")
    button(auth, "查看申请").click()
    code = auth.get_by_role("textbox")
    expect(code).to_be_focused()
    expect(auth.locator(".requested-scopes")).to_contain_text("发送资料包")
    expect(auth.locator(".task-detail")).to_contain_text("org.example.editor")
    code.fill("000111")
    code.press("Enter")
    expect(auth.get_by_role("alert")).to_have_text("授权码不匹配")
    expect(code).to_be_focused()
    code.fill("bac010")
    expect(auth.get_by_role("alert")).to_have_count(0)
    button(auth, "一致，授权").click()
    expect(auth).to_have_count(0)
    assert page.evaluate("fixture.auth") == [
        {"decisionId": 17, "authorizationCode": value} for value in ("000-111", "BAC-010")
    ]
    button(offer, "接收").click()
    expect(offer).to_have_count(0)
    assert page.evaluate("fixture.responses") == [{"accept": True, "decisionId": 14, "transferId": "docs"}]
    expect(page.locator(".section-title .count")).to_have_text(["1", "2"])
    copy = page.locator(".task-copy")
    button(copy, "暂停").click()
    button(copy, "继续").click()
    expect(button(copy, "暂停")).to_be_visible()
    assert page.evaluate("fixture.copies") == [
        {"id": "workspace-download", "action": action} for action in ("pause", "resume")
    ]
    # The progress highlight sweeps across the masked bar. Check both animation
    # states, then measure at rest so its translated pseudo-element isn't counted.
    progress = page.locator("#xferCard .bar i")
    assert progress.evaluate("e => getComputedStyle(e, '::after').animationName") == "sheen"
    page.emulate_media(reduced_motion="reduce")
    assert progress.evaluate("e => getComputedStyle(e, '::after').animationName") == "none"
    check_layout(page, "running transfers")
    verify(page, errors)


def check_review(browser):
    init = OFFER + PAIR + ACTION + """
        live.pending_receive_offer.sender_public_key_fingerprint = 'abc0'.repeat(16);
    """
    page, errors = setup(browser, 940, 640, "dark", init=init)
    side(page, "进行中")
    offer = page.locator(".decide").filter(has_text="Export.zip")
    expect(offer.locator(".task-head")).to_contain_text("和配对时的指纹不一致")
    expect(button(offer, "接收")).to_have_count(0)
    button(offer, "查看申请").click()
    expect(offer.locator(".fp-groups")).to_be_visible()
    check_layout(page, "changed fingerprint")
    button(offer, "拒绝").click()
    pair = page.locator(".decide").filter(has_text="Laptop")
    button(pair, "查看申请").click()
    expect(pair.locator(".pxcode")).to_be_visible()
    expect(pair.locator(".fp-groups bdi")).to_have_count(4)
    check_layout(page, "pairing")
    button(pair, "拒绝").click()
    action = page.locator(".decide").filter(has_text="Writer")
    expect(action.locator(".task-head")).to_contain_text("Studio")
    button(action, "查看申请").click()
    expect(action.locator(".task-detail")).to_contain_text("org.example.writer")
    button(action, "允许").click()
    expect(page.locator(".decide")).to_have_count(0)
    expect(page.locator(".empty")).to_contain_text("暂无传输")
    replies = page.evaluate("fixture.responses")
    assert replies[0] == {"accept": False, "decisionId": 14, "transferId": "docs"}
    assert replies[1] == {"accept": False, "decisionId": 15, "requestId": "pair"}
    assert replies[2]["accept"] and replies[2]["reviewed"]["request_id"] == "report"
    verify(page, errors)


def check_received(browser):
    init = """
        const row = fixture.data.list_transfers[1];
        const live = fixture.data.get_desktop_realtime_snapshot;
        live.receive_report = {
            history_id: row.id, verified: true, transfer_id: "receipt", root_name: row.root_name,
            security_mode: row.security_mode, sender_device_id: "studio", sender_device_name: "Studio",
            sender_public_key_fingerprint: null, file_count: 1, bundle: null, files: []
        };
        live.receive_transfer_status = {
            direction: "receive", phase: "completed", root_name: row.root_name,
            file_count: 1, file_index: 1, bytes_transferred: row.total_bytes,
            total_bytes: row.total_bytes, progress: 1, message: "", updated_at_ms: Date.now()
        };
    """
    page, errors = setup(browser, 940, 640, "dark", init=init)
    side(page, "进行中")
    row = page.locator(".run-stack")
    expect(row).to_contain_text("已校验")
    expect(row).to_contain_text("封面.png")
    expect(row).to_contain_text("Inbox")
    expect(row.locator(".received-actions")).to_be_visible()
    button(row, "打开文件").click()
    expect(page.get_by_role("dialog")).to_be_visible()
    page.keyboard.press("Escape")
    assert not page.evaluate("fixture.ops")
    button(row, "打开文件夹").click()
    assert page.evaluate("fixture.ops") == [["open_transfer_location", {"transferId": "record-1"}]]
    check_layout(page, "completed incoming file")
    verify(page, errors)


def check_paused(browser):
    init = """
        const queue = ["Release.zip", "Notes.txt"].map((label, i) => ({
            kind: "device", target: "studio", label, id: "send-" + i, enqueuedAtMs: Date.now(),
            pathsText: "/Example/" + label, paused: true
        }));
        localStorage.setItem("nekodrop.sendQueue", JSON.stringify(queue));
    """
    page, errors = setup(browser, 940, 640, "dark", init=init)
    side(page, "进行中")
    queue = page.locator(".run-stack")
    expect(queue.locator(".list-row")).to_have_count(2)
    expect(button(queue, "全部移除")).to_be_visible()
    expect(page.locator(".tb-title")).not_to_contain_text("在传")
    button(queue, "移除").click()
    expect(queue.locator(".list-row")).to_have_count(1)
    expect(button(queue, "全部移除")).to_have_count(0)
    expect(queue).to_contain_text("已暂停")
    expect(button(queue, "继续")).to_be_enabled()
    expect(page.locator(".tb-title")).not_to_contain_text("在传")
    button(queue, "移除").click()
    expect(page.locator(".empty")).to_contain_text("暂无传输")
    assert not page.evaluate("fixture.ops")
    verify(page, errors)


def check_devices(browser):
    for count, online in [(0, True), (1, True), (2, True), (4, True), (6, True), (4, False), (0, False)]:
        init = OFFER + f"""
            const old = fixture.data.list_transfers;
            fixture.data.list_transfers = Array.from({{ length: {count} }}, (_, i) => ({{
                ...old[i % old.length], id: 'item-' + i, root_name: 'Note-' + i + '.md'
            }}));
        """
        if count != 4 or not online:
            init += "live.pending_receive_offer = null;"
        if not online:
            init += "fixture.data.list_nearby_devices = [];"
        theme = "dark" if count in (1, 6) or not online else "light"
        page, errors = setup(browser, 1240, 678, theme, init=init)
        side(page, "Studio")
        details = page.locator(".device-details")
        expect(details.locator(".list-row")).to_have_count(count)
        expect(details.locator(".rule")).to_have_count(2)
        if online:
            expect(details.locator(".offer-row")).to_be_visible()
        settle(page)
        data = details.locator(":scope > .card").evaluate_all(
            "nodes => nodes.map(e => { const r=e.getBoundingClientRect(); return [r.top,r.bottom,r.width]; })")
        if online and count in (1, 2):
            assert abs(data[0][1]-data[1][1]) <= 1 and data[1][1] < data[2][0], data
        elif online:
            assert abs(data[0][1]-data[-1][1]) <= 1, data
        else:
            assert all(abs(row[2]-details.bounding_box()["width"]) <= 1 for row in data), data
        if count == 4 and online:
            incoming = page.locator(".grid2 > .decide")
            expect(incoming.locator(".file")).to_have_count(3)
            assert abs(incoming.bounding_box()["y"] - page.locator(".drop").bounding_box()["y"]) < 1
            page.set_viewport_size({"width": 940, "height": 640})
            settle(page)
            cards = [page.locator(name).bounding_box() for name in (
                ".grid2 > .decide", ".drop", ".route", ".device-history", ".device-details .rules")]
            assert all(a["y"]+a["height"] <= b["y"] for a, b in zip(cards, cards[1:])), cards
            button(incoming, "拒绝").click()
            expect(incoming).to_contain_text("已拒绝")
        check_layout(page, "device history " + str(count))
        verify(page, errors)


def check_locales(browser):
    for i, locale in enumerate(("zh-CN", "zh-TW", "en", "ja", "ko", "de", "fr", "es", "pt-BR", "ru")):
        page, errors = setup(browser, 940, 640, "dark" if i % 2 else "light", locale,
                             OFFER + PAIR + AUTH + ACTION + PENDING + SENDING + COPY)
        page.locator(".side-item .badge").filter(has_text="5").click()
        expect(page.locator(".decide-grid > .card")).to_have_count(5)
        check_rows(page)
        page.emulate_media(reduced_motion="reduce")
        check_layout(page, "folded activity")
        for toggle in page.locator(".task-toggle").all():
            toggle.click()
        expect(page.locator(".task-detail:visible")).to_have_count(5)
        check_layout(page, "expanded activity")
        assert not page.evaluate("fixture.auth.length + fixture.responses.length + fixture.imports.length")
        verify(page, errors)


def check_prototype(browser):
    """The reference HTML has its own templates. Check the same example as the client."""
    doc = Path(__file__).resolve().parents[4] / "docs/prototypes/desktop-panel-a.html"
    page = browser.new_page(viewport={"width": 1356, "height": 798}, reduced_motion="reduce")
    page.set_default_timeout(4500)
    errors = []
    page.route("https://**/*", lambda route: route.abort())
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(doc.as_uri())
    settle(page)
    details = page.locator(".device-details")
    boxes = [details.locator(name).bounding_box() for name in (".device-history", ".rules")]
    bottoms = [box["y"] + box["height"] for box in boxes]
    assert abs(bottoms[0] - bottoms[1]) < 1, boxes
    page.locator('[data-page="activity"]').click()
    expect(page.locator(".section-title .count")).to_have_text(["3", "2"])
    check_rows(page, first_screen=True)
    tasks = page.locator(".task-toggle")
    tasks.first.press("Space")
    expect(page.locator(".task-detail:visible .file")).to_have_count(3)
    expect(page.locator(".task-detail:visible .fp-groups bdi")).to_have_count(4)
    tasks.first.press("Escape")
    button(page, "查看申请").click()
    box = page.locator(".task-detail:visible input")
    expect(box).to_be_focused()
    box.fill("000111")
    # Re-render another row while typing. Do not discard the code.
    button(page, "接收").click()
    expect(box).to_have_value("000111")
    incoming = page.locator(".run-stack .card").filter(has_text="正在接收")
    expect(incoming.locator(".files")).to_have_count(0)
    button(incoming, "取消").click()
    expect(box).to_have_value("000111")
    box.press("Enter")
    expect(page.locator(".code-error:visible")).to_have_text("授权码不匹配")
    box.fill("418205")
    box.press("Enter")
    expect(page.locator(".section-title .count")).to_have_text(["1", "3"])
    bundle = page.locator(".decide-bundle")
    bundle.locator(".task-toggle").click()
    button(bundle, "删除").click()
    expect(button(bundle, "取消")).to_be_focused()
    page.keyboard.press("Escape")
    expect(button(bundle, "删除")).to_be_focused()
    button(bundle, "跳过冲突导入").click()
    expect(bundle).to_have_count(0)
    assert not errors, errors
    page.context.close()


if __name__ == "__main__":
    with sync_playwright() as playwright:
        chrome = playwright.chromium.launch(channel="chrome")
        check_mixed(chrome)
        check_review(chrome)
        check_received(chrome)
        check_paused(chrome)
        check_devices(chrome)
        check_locales(chrome)
        check_prototype(chrome)
        chrome.close()
