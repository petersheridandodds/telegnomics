"""Print built pages to PDF with a headless browser, keeping their links.

Usage:
    python3 build/make_pdf.py standalone/Veep-Gary-Walsh.html cards/Veep-Gary-Walsh.pdf
    python3 build/make_pdf.py site/archetypome/characters/Veep-Gary-Walsh/index.html out.pdf --view basic

The PDF is one page, the width of the wide layout and as tall as the page's
content. Needs Playwright and a Chromium-based browser:
    python3 -m pip install playwright
    python3 -m playwright install chromium
"""
import argparse
import os

from playwright.sync_api import sync_playwright

PAGE_WIDTH = 1240


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("page")
    parser.add_argument("pdf")
    parser.add_argument("--view", choices=["basic", "advanced"], default="advanced")
    parser.add_argument("--browser", default=None, help="path to a Chromium-based browser")
    arguments = parser.parse_args()

    address = "file://" + os.path.abspath(arguments.page)
    os.makedirs(os.path.dirname(os.path.abspath(arguments.pdf)), exist_ok=True)
    with sync_playwright() as playwright:
        options = {}
        if arguments.browser:
            options["executable_path"] = arguments.browser
        browser = playwright.chromium.launch(**options)
        page = browser.new_page(viewport={"width": PAGE_WIDTH, "height": 900})
        page.goto(address)
        page.evaluate("view => document.body.setAttribute('data-view', view)", arguments.view)
        page.evaluate("() => document.documentElement.setAttribute('data-theme', 'light')")
        page.emulate_media(media="print", color_scheme="light")
        page.evaluate("() => document.fonts.ready")
        height = page.evaluate("() => Math.ceil(document.documentElement.scrollHeight)")
        page.pdf(
            path=arguments.pdf,
            width="{}px".format(PAGE_WIDTH),
            height="{}px".format(height + 2),
            print_background=True,
            margin={"top": "0", "right": "0", "bottom": "0", "left": "0"},
        )
        browser.close()
    print("wrote", arguments.pdf)


if __name__ == "__main__":
    main()
