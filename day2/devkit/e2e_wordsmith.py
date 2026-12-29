import json, re, time
from playwright.sync_api import sync_playwright

import os; SHOTS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "shots"); os.makedirs(SHOTS, exist_ok=True)
BASE = "http://127.0.0.1:5173/wordsmith-dev.html"
bank = json.load(open(__import__("os").path.join(__import__("os").path.dirname(__file__), "question_bank.json")))["tasks"]
ans = {(t["mode"], t["position"]): t["answer"] for t in bank}
results = []

def check(name, cond, detail=""):
    results.append((name, bool(cond)))
    print(("PASS " if cond else "FAIL ") + name + (f"  [{detail}]" if detail else ""))

with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    page = ctx.new_page()
    errors = []
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append("PAGEERROR " + str(e)))

    page.goto(BASE)
    start_btn = page.get_by_role("button", name=re.compile("START THE WORDSMITH"))
    start_btn.wait_for(timeout=20000)
    check("instructions screen renders", page.get_by_text("Six challenges. One word champion.").is_visible())
    check("dev banner is shown in dev", page.get_by_text("DEVELOPMENT MOCK").is_visible())
    html = page.content()
    leaked = [t["answer"] for t in bank if t["mode"] == 1 and f'>{t["answer"]}<' in html]
    check("no mode-1 answers in the page before play", not leaked, str(leaked))
    check("no horizontal scroll on phone (instructions)", page.evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth"))
    page.screenshot(path=f"{SHOTS}/01-instructions-mobile.png", full_page=True)

    start_btn.click()
    page.get_by_role("heading", name="Word Scramble").wait_for(timeout=10000)
    check("mode 1 becomes active", True)
    check("five task chips shown", page.locator(".ws-chip").count() == 5)
    t1 = page.locator(".ws-timer").inner_text(); time.sleep(1.3); t2 = page.locator(".ws-timer").inner_text()
    check("countdown timer ticks", t1 != t2, f"{t1} -> {t2}")

    page.get_by_label("Your answer").fill(ans[(1, 1)])
    page.get_by_role("button", name="SUBMIT", exact=True).click()
    page.get_by_text("Correct. +20 points.").wait_for(timeout=10000)
    check("correct typed answer shows +20", True)

    page.locator(".ws-chip").nth(1).click()
    page.get_by_label("Your answer").fill("zzzz")
    page.get_by_role("button", name="SUBMIT", exact=True).click()
    page.get_by_text("No points for this task.").wait_for(timeout=10000)
    check("wrong typed answer shows no points", True)

    page.locator(".ws-chip").nth(2).click()
    page.get_by_role("button", name=re.compile("USE HINT")).click()
    page.locator(".ws-hint").wait_for(timeout=10000)
    check("hint text appears after use", page.locator(".ws-hint").is_visible())

    score_text = page.locator(".ws-score-row").inner_text().replace("\n", " ")
    check("mode points show 20", re.search(r"MODE POINTS\s+20", score_text) is not None, score_text)
    page.screenshot(path=f"{SHOTS}/02-mode1-mobile.png", full_page=True)

    page.get_by_role("button", name="FINISH THIS MODE EARLY").click()
    page.get_by_role("button", name="TAP AGAIN TO FINISH THIS MODE").click()
    page.get_by_role("heading", name="Wordle").wait_for(timeout=10000)
    check("finishing mode 1 unlocks Wordle", True)

    page.locator(".ws-chip").nth(0).click()
    for ch in ans[(2, 1)]:
        page.get_by_role("button", name=ch.upper(), exact=True).click()
    page.get_by_role("button", name="Submit guess").click()
    page.get_by_text("Solved. +20 points.").wait_for(timeout=10000)
    check("on-screen keyboard solves Wordle for +20", True)
    greens = page.locator(".ws-key.correct").count()
    check("keyboard colours correct letters", greens >= 4, f"green keys={greens}")
    page.screenshot(path=f"{SHOTS}/03-wordle-solved-mobile.png", full_page=True)

    page.locator(".ws-chip").nth(1).click()
    page.keyboard.type(ans[(2, 2)])
    page.keyboard.press("Enter")
    page.wait_for_function("document.querySelectorAll('.ws-feedback.good').length >= 1", timeout=10000)
    check("physical keyboard solves a Wordle puzzle", True)

    page.locator(".ws-chip").nth(2).click()
    page.keyboard.type("zzzzz")
    page.keyboard.press("Enter")
    time.sleep(1.0)
    alert_text = page.locator("[role=alert]").all_inner_texts()
    check("non-dictionary guess is refused with a clear message", any("allowed list" in t for t in alert_text), str(alert_text))
    page.locator(".ws-key.wide", has_text="⌫").first.click()
    for _ in range(5): page.locator(".ws-key.wide", has_text="⌫").first.click()

    check("mobile page does not scroll sideways (Wordle)", page.evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth"))

    for expected in ["Missing Letters", "Anagrams", "Word Association", "Riddles"]:
        page.get_by_role("button", name="FINISH THIS MODE EARLY").click()
        page.get_by_role("button", name="TAP AGAIN TO FINISH THIS MODE").click()
        time.sleep(0.4)
        if expected != "Riddles":
            page.get_by_role("heading", name=expected).wait_for(timeout=10000)
    page.get_by_role("button", name="FINISH THIS MODE EARLY").click()
    page.get_by_role("button", name="TAP AGAIN TO FINISH THIS MODE").click()
    page.get_by_text("INTERNAL SCORE").wait_for(timeout=15000)
    check("results screen appears after all six modes", True)
    tournament_block = page.locator(".ws-result-grid").inner_text().replace("\n", " ")
    check("results show internal and tournament scores", "INTERNAL SCORE" in tournament_block and "TOURNAMENT SCORE" in tournament_block, tournament_block)
    page.screenshot(path=f"{SHOTS}/04-results-mobile.png", full_page=True)

    real_errors = [e for e in errors if "fonts.g" not in e and "net::ERR" not in e and "Failed to load resource" not in e]
    check("no JavaScript errors during play", not real_errors, " | ".join(real_errors[:3]))

    desk = browser.new_context(viewport={"width": 1280, "height": 820})
    dp = desk.new_page(); dp.goto(BASE)
    dp.get_by_role("button", name=re.compile("START THE WORDSMITH")).wait_for(timeout=20000)
    dp.screenshot(path=f"{SHOTS}/05-instructions-desktop.png", full_page=True)
    check("desktop layout renders", True)

    browser.close()

passed = sum(1 for _, ok in results if ok)
print(f"\n{passed}/{len(results)} browser checks passed")
