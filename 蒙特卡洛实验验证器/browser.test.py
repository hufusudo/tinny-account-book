"""Browser acceptance: serve the repository on :8128, or pass a base URL."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import json
import sys

MODULE = Path(__file__).resolve().parent
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8128/'
URL = BASE.rstrip('/') + '/' + MODULE.name + '/index.html'
ARTIFACTS = Path('/tmp/monte-carlo-qa')
ARTIFACTS.mkdir(exist_ok=True)


def state(page):
    return page.evaluate('''() => ({
      status: document.querySelector('#status-text').textContent,
      progress: document.querySelector('#progress-copy').textContent,
      pct: document.querySelector('#progress-pct').textContent,
      step: document.querySelector('#step').textContent,
      toggle: document.querySelector('#toggle-text').textContent,
      toggleDisabled: document.querySelector('#toggle').disabled,
      stepDisabled: document.querySelector('#step').disabled,
      stayRate: document.querySelector('#stay-rate').textContent,
      switchRate: document.querySelector('#switch-rate').textContent,
      stayCount: document.querySelector('#stay-count').textContent,
      switchCount: document.querySelector('#switch-count').textContent,
      stayBar: document.querySelector('#stay-bar').style.transform,
      switchBar: document.querySelector('#switch-bar').style.transform,
      trial: document.querySelector('#trial-result').textContent,
      doorContents: [...document.querySelectorAll('.door-content')].map((el) => el.textContent),
      doorTags: [...document.querySelectorAll('.door-tag')].map((el) => el.textContent),
      error: document.querySelector('#error-main').textContent,
      errStay: document.querySelector('#err-stay').textContent,
      errSwitch: document.querySelector('#err-switch').textContent,
      recordCount: document.querySelector('#record-count').textContent,
      xLabel: document.querySelector('#trend-x-label').textContent,
      historyLabel: document.querySelector('#window-note').textContent,
      trendPaths: document.querySelectorAll('#trend-series path').length,
      trendCircles: document.querySelectorAll('#trend-series circle').length,
      trendEmpty: Boolean(document.querySelector('#trend-series text.empty-text')),
      piInline: document.querySelector('#pi-inline').textContent,
      inside: document.querySelector('#inside-count').textContent,
      outside: document.querySelector('#outside-count').textContent,
      receipt: document.querySelector('#pi-receipt').textContent,
      hitRate: document.querySelector('#hit-rate').textContent,
      caption: document.querySelector('#caption').textContent,
      hash: location.hash,
      modeMonty: document.querySelector('#mode-monty').getAttribute('aria-pressed'),
      modePi: document.querySelector('#mode-pi').getAttribute('aria-pressed'),
      rate10: document.querySelector('[data-rate="10"]').getAttribute('aria-pressed'),
      rate100: document.querySelector('[data-rate="100"]').getAttribute('aria-pressed'),
      reduced: document.body.dataset.reduced,
      piHidden: document.querySelector('#pi-view').hidden,
      montyHidden: document.querySelector('#monty-view').hidden,
      canvasLength: document.querySelector('#pi-canvas').toDataURL().length,
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
    })''')


def wait_status(page, text, timeout=10000):
    page.wait_for_function(
        'text => document.querySelector("#status-text").textContent === text',
        arg=text, timeout=timeout)


def trials(page):
    return int(state(page)['progress'].split('/')[0].replace(',', '').strip())


def snapshot(page, name):
    page.wait_for_timeout(420)
    page.screenshot(path=str(ARTIFACTS / name), full_page=True)


with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    page = browser.new_page(viewport={'width': 1440, 'height': 1100})
    errors = []
    page.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
    page.on('console', lambda m: errors.append('console: ' + m.text) if m.type == 'error' else None)

    page.goto(URL, wait_until='networkidle')

    # 初始态：不显示实验数据，只给出目标与理论线。
    initial = state(page)
    assert initial['status'] == '待开始', initial
    assert initial['progress'] == '0 / 1,000'
    assert initial['step'] == '单步一局'
    assert initial['toggle'] == '开始连续模拟'
    assert initial['error'] == '—'
    assert initial['trendEmpty'] is True
    assert initial['hash'] == '#m=monty&r=10'
    assert initial['modeMonty'] == 'true' and initial['modePi'] == 'false'
    assert initial['montyHidden'] is False and initial['piHidden'] is True
    assert initial['overflow'] is False
    snapshot(page, 'monty-initial.png')

    # 单步：只推进一局，但同一局同时结算坚持与换门。
    page.locator('#step').click()
    page.wait_for_timeout(100)
    one = state(page)
    assert trials(page) == 1
    assert one['status'] == '已暂停'
    assert one['stayCount'].endswith('/ 1 局')
    assert one['switchCount'].endswith('/ 1 局')
    assert one['trial'].startswith('本局：')
    assert one['doorContents'].count('车') == 1
    assert len(one['doorContents']) == 3
    assert one['recordCount'] == '0 / 50 条记录'
    assert one['xLabel'] == '第 1 局'
    assert one['trendCircles'] > 0
    assert one['error'] != '—'
    assert one['stayBar'].startswith('scaleX(') and one['switchBar'].startswith('scaleX(')
    snapshot(page, 'monty-step-one.png')

    # 第 10 局写入第一条收敛记录；条形与误差同步更新。
    for _ in range(9):
        page.locator('#step').click()
    page.wait_for_timeout(120)
    ten = state(page)
    assert trials(page) == 10
    assert ten['recordCount'] == '1 / 50 条记录'
    assert ten['xLabel'] == '第 10 局'
    assert ten['trendPaths'] == 2
    assert ten['errStay'] != '—' and ten['errSwitch'] != '—'

    # 复位只清空当前实验。
    page.locator('#reset').click()
    reset = state(page)
    assert reset['status'] == '待开始'
    assert trials(page) == 0
    assert reset['doorContents'] == ['?', '?', '?']
    assert reset['recordCount'] == '0 / 50 条记录'
    assert reset['error'] == '—'

    # 100× 连续模拟：达到 1000 局自动停止，窗口保留最后 50 条记录。
    page.locator('[data-rate="100"]').click()
    assert state(page)['hash'] == '#m=monty&r=100'
    page.locator('#toggle').click()
    wait_status(page, '已完成')
    done = state(page)
    assert trials(page) == 1000
    assert done['progress'] == '1,000 / 1,000'
    assert done['pct'] == '100%'
    assert done['stayCount'].endswith('/ 1,000 局')
    assert done['switchCount'].endswith('/ 1,000 局')
    stay_wins = int(done['stayCount'].split()[0].replace(',', ''))
    switch_wins = int(done['switchCount'].split()[0].replace(',', ''))
    assert stay_wins + switch_wins == 1000
    assert 0.25 < stay_wins / 1000 < 0.42, stay_wins
    assert 0.58 < switch_wins / 1000 < 0.75, switch_wins
    assert done['recordCount'] == '50 / 50 条记录'
    assert done['xLabel'] == '第 510–1,000 局'
    assert done['trendPaths'] == 2
    assert done['trendEmpty'] is False
    assert done['error'] != '—'
    assert done['toggle'] == '实验已完成' and done['toggleDisabled'] is True
    assert done['stepDisabled'] is True
    assert '完成' in done['caption']
    snapshot(page, 'monty-done.png')

    # 暂停冻结样本；恢复后继续沿同一序列推进。
    page.locator('#reset').click()
    page.locator('[data-rate="10"]').click()
    page.locator('#toggle').click()
    page.wait_for_timeout(320)
    page.locator('#toggle').click()
    paused = trials(page)
    assert paused > 0
    assert state(page)['status'] == '已暂停'
    assert state(page)['toggle'] == '开始连续模拟'
    page.wait_for_timeout(240)
    assert trials(page) == paused

    # 播放中切换步频不重置样本。
    page.locator('#reset').click()
    page.locator('#toggle').click()
    page.wait_for_timeout(160)
    page.locator('[data-rate="100"]').click()
    page.wait_for_timeout(60)
    page.locator('#toggle').click()
    changed = state(page)
    assert changed['hash'] == '#m=monty&r=100'
    assert trials(page) > 0
    assert changed['status'] == '已暂停'
    monty_trials = trials(page)

    # 两个模式各自保留运行状态；π 入口使用「单步掷点」。
    page.locator('#mode-pi').click()
    pi_empty = state(page)
    assert pi_empty['modePi'] == 'true' and pi_empty['montyHidden'] is True
    assert pi_empty['piHidden'] is False
    assert pi_empty['status'] == '待开始'
    assert trials(page) == 0
    assert pi_empty['step'] == '单步掷点'
    assert pi_empty['piInline'] == '—'
    page.locator('#step').click()
    page.wait_for_timeout(100)
    pi_one = state(page)
    assert trials(page) == 1
    assert pi_one['piInline'] != '—'
    assert pi_one['receipt'] in ('最近一点：圆内', '最近一点：圆外')
    assert pi_one['xLabel'] == '第 1 点'
    assert int(pi_one['inside']) + int(pi_one['outside']) == 1
    page.locator('#mode-monty').click()
    assert trials(page) == monty_trials
    assert state(page)['modeMonty'] == 'true'
    page.locator('#mode-pi').click()
    assert trials(page) == 1

    # π 连续模拟：10000 点，估计接近 π，散点落在画布上。
    page.locator('[data-rate="100"]').click()
    page.locator('#toggle').click()
    wait_status(page, '已完成', timeout=12000)
    pi_done = state(page)
    assert trials(page) == 10000
    assert pi_done['progress'] == '10,000 / 10,000'
    estimate = float(pi_done['piInline'])
    error_value = float(pi_done['error'])
    assert abs(estimate - 3.14159265) < 0.06, estimate
    assert abs(error_value - abs(3.14159265 - estimate)) < 0.00002, (error_value, estimate)
    inside = int(pi_done['inside'].replace(',', ''))
    outside = int(pi_done['outside'].replace(',', ''))
    assert inside + outside == 10000
    assert 0.76 < inside / 10000 < 0.81
    assert pi_done['recordCount'] == '50 / 50 条记录'
    assert pi_done['xLabel'] == '第 5,100–10,000 点'
    assert pi_done['trendPaths'] == 1
    assert pi_done['trendCircles'] > 0
    assert pi_done['canvasLength'] > 1000
    assert '完成' in pi_done['caption']
    assert pi_done['modePi'] == 'true'
    snapshot(page, 'pi-done.png')

    # 复位后画布回到空网格；单步点仍可见。
    page.locator('#reset').click()
    pi_reset = state(page)
    assert trials(page) == 0
    assert pi_reset['piInline'] == '—'
    assert pi_reset['recordCount'] == '0 / 50 条记录'
    assert pi_reset['trendEmpty'] is True
    assert pi_reset['canvasLength'] > 1000
    page.locator('#step').click()
    page.wait_for_timeout(100)
    assert trials(page) == 1
    assert state(page)['receipt'] in ('最近一点：圆内', '最近一点：圆外')

    # 减少动效开关写回 body 状态。
    page.locator('#reduced').check()
    assert state(page)['reduced'] == 'true'
    page.locator('#reduced').uncheck()
    assert state(page)['reduced'] == 'false'

    # 键盘：→ 单步，Home 复位，空格开始 / 暂停。
    page.locator('#reset').click()
    page.locator('h1').click()
    page.keyboard.press('ArrowRight')
    assert trials(page) == 1
    page.keyboard.press('Home')
    assert trials(page) == 0
    page.keyboard.press('Space')
    page.wait_for_timeout(260)
    page.keyboard.press('Space')
    playing_pause = trials(page)
    assert playing_pause > 0
    assert state(page)['status'] == '已暂停'
    page.wait_for_timeout(220)
    assert trials(page) == playing_pause

    # 地址栏恢复模式与步频；窄宽不产生整页横向溢出。
    page.goto('about:blank')
    page.goto(URL + '#m=pi&r=100', wait_until='networkidle')
    restored = state(page)
    assert restored['modePi'] == 'true'
    assert restored['rate100'] == 'true'
    assert restored['status'] == '待开始'
    page.set_viewport_size({'width': 390, 'height': 844})
    page.goto('about:blank')
    page.goto(URL, wait_until='networkidle')
    page.locator('#step').click()
    narrow = state(page)
    assert narrow['overflow'] is False, narrow['overflow']
    assert page.evaluate('document.documentElement.scrollWidth') <= 390
    snapshot(page, 'narrow.png')
    page.locator('#mode-pi').click()
    page.locator('#step').click()
    narrow_pi = state(page)
    assert narrow_pi['overflow'] is False
    assert narrow_pi['piInline'] != '—'
    assert page.locator('#pi-canvas').bounding_box()['width'] > 200
    snapshot(page, 'narrow-pi.png')

    # file:// 直接打开也能运行；模块不依赖 CDN。
    file_url = (MODULE / 'index.html').resolve().as_uri()
    page.goto(file_url, wait_until='load')
    page.locator('#step').click()
    page.wait_for_timeout(100)
    assert trials(page) == 1
    assert state(page)['status'] == '已暂停'

    assert not errors, errors
    print(json.dumps({
        'montyDone': {'stay': stay_wins, 'switch': switch_wins, 'error': done['error']},
        'piDone': {'estimate': estimate, 'error': error_value, 'inside': inside},
        'screenshots': str(ARTIFACTS)
    }, ensure_ascii=False))
    browser.close()
