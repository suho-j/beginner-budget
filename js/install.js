/* beginner-budget-app install.js
   아이랑픽 스타일 웹앱 등록(PWA 설치) 버튼 및 설치 안내 모달:
   - 헤더의 '앱으로 쓰기' 버튼과 설정 탭에서 기기별 맞춤 설치 안내 모달을 연다.
   - Android/Chrome 등 beforeinstallprompt 지원 환경에서는 바로 설치 버튼 제공.
   - iOS Safari / 비-Safari / 삼성 인터넷 / 인앱 브라우저 / macOS Safari / 데스크톱별 단계 안내 + 주소 복사 지원.
   - standalone 실행 중이거나 설치가 끝나면(appinstalled) 진입 버튼을 숨긴다. */
(function (window, document) {
  'use strict';

  const DISPLAY_MODE_QUERY =
    '(display-mode: standalone), (display-mode: minimal-ui), (display-mode: fullscreen), (display-mode: window-controls-overlay)';

  function detectPlatform(userAgent) {
    const ua = typeof userAgent === 'string' ? userAgent : '';
    if (/iphone|ipad|ipod/i.test(ua)) return 'ios';
    if (/android/i.test(ua)) return 'android';
    return 'other';
  }

  function getInstallPlatform(input = {}) {
    const userAgent = typeof input.userAgent === 'string' ? input.userAgent : '';
    const platform = typeof input.platform === 'string' ? input.platform : '';
    const maxTouchPoints = typeof input.maxTouchPoints === 'number' ? input.maxTouchPoints : 0;

    const ios =
      /iPad|iPhone|iPod/i.test(userAgent) ||
      ((platform === 'MacIntel' || /Macintosh/i.test(userAgent)) && maxTouchPoints > 1);
    const os = ios
      ? 'ios'
      : /Android/i.test(userAgent)
        ? 'android'
        : /Mac/i.test(platform || userAgent)
          ? 'mac'
          : 'desktop';
    const browser = /SamsungBrowser\//i.test(userAgent)
      ? 'samsung'
      : /Chrome\/|Chromium\/|Edg[A-Z]*\/|CriOS\//i.test(userAgent)
        ? 'chromium'
        : /Safari\//i.test(userAgent) && !/FxiOS\/|OPiOS\/|DuckDuckGo\//i.test(userAgent)
          ? 'safari'
          : 'other';
    const inApp =
      /KAKAOTALK|Instagram|FBAN|FBAV|\bLine\/|NAVER|DaumApps|\bGSA\/|\bwv\b/i.test(userAgent);
    return { os, browser, inApp };
  }

  function getInstallUrl(origin) {
    if (typeof origin !== 'string' || !origin) return '';
    try {
      const url = new URL(origin);
      const isLocal =
        url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
      if (url.protocol !== 'https:' && !isLocal) return '';
      return `${url.origin}/`;
    } catch (_) {
      return '';
    }
  }

  function needsCopyRow(platform = {}) {
    return Boolean(
      platform.inApp ||
      (platform.os === 'ios' && platform.browser !== 'safari') ||
      (platform.os === 'android' && platform.browser === 'other')
    );
  }

  function buildInstallSteps(platform = {}) {
    if (platform.inApp || (platform.os === 'android' && platform.browser === 'other')) {
      return [
        {
          title: platform.inApp ? '앱 안의 브라우저 메뉴를 열어요' : '다른 브라우저에서 열어요',
          description: platform.inApp
            ? '메뉴에 ‘브라우저로 열기’가 있으면 선택해 주세요. 메뉴 이름은 앱마다 달라요.'
            : 'Chrome 또는 삼성 인터넷에서 처음 가계부를 열어 주세요.'
        },
        {
          title: '메뉴가 없으면 아래 주소를 복사해요',
          description: `${platform.os === 'ios' ? 'Safari' : 'Chrome 또는 삼성 인터넷'}에 붙여 넣고 ‘앱으로 쓰기’를 다시 눌러 주세요.`
        }
      ];
    }
    if (platform.os === 'ios') {
      return [
        {
          title: platform.browser === 'safari' ? 'Safari 메뉴에서 공유' : '복사한 주소를 Safari에서 열어요',
          shareIcon: platform.browser === 'safari',
          description:
            platform.browser === 'safari'
              ? '주소창의 공유 버튼 또는 페이지 메뉴를 눌러 공유를 열어 주세요.'
              : '아래 주소를 복사해 Safari에 붙여 넣어 주세요.'
        },
        {
          title:
            platform.browser === 'safari'
              ? '‘홈 화면에 추가’를 선택해요'
              : '공유 → ‘홈 화면에 추가’를 선택해요',
          description: '공유 목록에 없으면 맨 아래 ‘동작 편집’에서 추가할 수 있어요.'
        },
        {
          title: '‘추가’를 눌러 마무리해요',
          description: '‘웹 앱으로 열기’가 보이면 켜고, ‘추가’를 눌러 주세요.'
        }
      ];
    }
    if (platform.os === 'android') {
      if (platform.browser === 'samsung') {
        return [
          {
            title: '삼성 인터넷 메뉴를 열어요',
            description: '‘현재 페이지 추가’ 또는 주소창의 설치 아이콘을 찾아 주세요.'
          },
          {
            title: '‘홈 화면’ 또는 ‘앱스 화면’을 선택해요',
            description: '기기에 표시되는 추가·설치 안내를 따라 주세요.'
          }
        ];
      }
      return [
        {
          title: '브라우저 메뉴를 열어요',
          description: 'Chrome에서는 주소창 옆 더보기 메뉴(⋮)를 눌러 주세요.'
        },
        {
          title: '‘설치’ 또는 ‘홈 화면에 추가’를 찾아요',
          description: 'Chrome에서는 ‘앱 설치’ 또는 ‘홈 화면에 추가’에서 이어서 진행해 주세요. 메뉴 이름은 버전에 따라 달라요.'
        }
      ];
    }
    if (platform.os === 'mac' && platform.browser === 'safari') {
      return [
        {
          title: 'Safari에서 파일 → ‘Dock에 추가’',
          description: 'macOS Sonoma 14 이상에서 사용할 수 있어요.'
        },
        {
          title: '이름을 확인하고 ‘추가’를 눌러요',
          description: 'Dock의 처음 가계부 아이콘으로 바로 열 수 있어요.'
        }
      ];
    }
    return [
      {
        title: '주소창의 설치 아이콘을 찾아요',
        description: 'Chrome·Edge에서는 주소창 오른쪽 또는 브라우저 메뉴의 ‘설치’ 항목을 확인해 주세요.'
      },
      {
        title: '기기의 설치 안내를 따라요',
        description: '설치 메뉴가 없으면 Chrome·Edge에서 열거나 휴대폰에서 홈 화면에 추가할 수 있어요.'
      }
    ];
  }

  function describeInstallState(state = {}) {
    if (state.standalone || state.installed) {
      return { status: 'installed', visible: false, showGuide: false, message: '', buttonLabel: '앱으로 쓰기' };
    }
    if (state.canPrompt) {
      return {
        status: 'prompt',
        visible: true,
        showGuide: false,
        message: '버튼을 누르면 홈 화면에 바로가기를 추가할 수 있어요.',
        buttonLabel: '홈 화면에 추가'
      };
    }
    if (state.platform === 'ios') {
      return {
        status: 'ios',
        visible: true,
        showGuide: true,
        message: 'Safari 공유 메뉴에서 홈 화면에 추가할 수 있어요.',
        buttonLabel: '추가 방법 보기'
      };
    }
    return {
      status: 'manual',
      visible: true,
      showGuide: true,
      message: '브라우저 메뉴에서 홈 화면에 추가할 수 있어요.',
      buttonLabel: '추가 방법 보기'
    };
  }

  function describeDialogState(state = {}) {
    const isInstalled = Boolean(state.isInstalled);
    const hasPrompt = Boolean(state.hasPrompt);
    const promptState = state.promptState || 'idle';
    const platform = state.platform || { os: 'desktop', browser: 'other', inApp: false };
    let statusText = '';
    if (isInstalled) {
      statusText = '처음 가계부가 추가되었어요. 기기의 처음 가계부 아이콘으로 다시 열어 보세요.';
    } else if (promptState === 'accepted') {
      statusText = '설치 요청을 보냈어요. 기기에 처음 가계부 아이콘이 생겼는지 확인해 주세요.';
    } else if (promptState === 'dismissed') {
      statusText = '설치를 취소했어요. 원할 때 다시 추가할 수 있어요.';
    } else if (promptState === 'error') {
      statusText = '설치 창을 열지 못했어요. 아래 브라우저 메뉴로 추가해 주세요.';
    } else if (promptState === 'prompting') {
      statusText = '기기의 설치 창에서 계속해 주세요.';
    }
    return {
      title: '홈 화면에 처음 가계부 추가',
      description: platform.inApp
        ? '앱 안의 브라우저에서는 먼저 Safari나 Chrome으로 열어 주세요.'
        : '아이콘 한 번으로 오늘의 수입·지출과 잔액을 바로 확인해요.',
      statusText,
      showPromptButton: !isInstalled && hasPrompt,
      showSteps: !isInstalled && !hasPrompt,
      showCopyRow: !isInstalled && needsCopyRow(platform),
      closeLabel: isInstalled ? '닫기' : '나중에'
    };
  }

  const api = {
    DISPLAY_MODE_QUERY,
    detectPlatform,
    getInstallPlatform,
    getInstallUrl,
    needsCopyRow,
    buildInstallSteps,
    describeInstallState,
    describeDialogState
  };
  window.BudgetInstall = api;

  /* ---------- 브라우저 UI (Node 테스트 환경에서는 건너뜀) ---------- */
  if (!document || typeof document.getElementById !== 'function') return;

  const navigatorRef = typeof navigator !== 'undefined' ? navigator : null;
  let deferredPrompt = null;
  let installed = false;
  let promptState = 'idle';
  let copyStatus = '';
  let lastOpener = null;

  function isStandalone() {
    if (typeof window.matchMedia === 'function' && window.matchMedia(DISPLAY_MODE_QUERY).matches) {
      return true;
    }
    return Boolean(navigatorRef && navigatorRef.standalone === true);
  }

  function currentPlatform() {
    if (!navigatorRef) return { os: 'desktop', browser: 'other', inApp: false };
    return getInstallPlatform({
      userAgent: navigatorRef.userAgent || '',
      platform: navigatorRef.platform || '',
      maxTouchPoints: typeof navigatorRef.maxTouchPoints === 'number' ? navigatorRef.maxTouchPoints : 0
    });
  }

  function legacyPlatform() {
    const info = currentPlatform();
    if (info.os === 'ios') return 'ios';
    if (info.os === 'android') return 'android';
    return 'other';
  }

  function createShareIcon() {
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '17');
    svg.setAttribute('height', '17');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    const paths = [
      ['path', { d: 'M12 3v12' }],
      ['path', { d: 'm17 8-5-5-5 5' }],
      ['path', { d: 'M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5' }]
    ];
    for (const [tag, attrs] of paths) {
      const el = document.createElementNS(svgNS, tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
      svg.appendChild(el);
    }
    return svg;
  }

  function elements() {
    const dialog = document.getElementById('install-dialog');
    const settingsRoot =
      typeof document.querySelector === 'function' ? document.querySelector('[data-install-control]') : null;
    return {
      trigger: document.getElementById('install-trigger'),
      dialog,
      dialogTitle: document.getElementById('install-dialog-title'),
      dialogDescription: document.getElementById('install-dialog-description'),
      dialogStatus: dialog ? dialog.querySelector('[data-install-dialog-status]') : null,
      promptHint: dialog ? dialog.querySelector('[data-install-prompt-hint]') : null,
      stepsList: dialog ? dialog.querySelector('[data-install-steps]') : null,
      copyRow: dialog ? dialog.querySelector('[data-install-copy-row]') : null,
      urlInput: dialog ? dialog.querySelector('[data-install-url]') : null,
      copyButton: dialog ? dialog.querySelector('[data-install-copy]') : null,
      copyStatus: dialog ? dialog.querySelector('[data-install-copy-status]') : null,
      promptButton: dialog ? dialog.querySelector('[data-install-prompt-button]') : null,
      closeButtons: dialog ? Array.from(dialog.querySelectorAll('[data-install-close]')) : [],
      closeAction: dialog ? dialog.querySelector('[data-install-close-action]') : null,
      settingsRoot,
      settingsStatus: settingsRoot ? settingsRoot.querySelector('[data-install-status]') : null,
      settingsButton: settingsRoot ? settingsRoot.querySelector('[data-install-button]') : null,
      settingsGuide: settingsRoot ? settingsRoot.querySelector('[data-install-guide]') : null
    };
  }

  function renderDialog(els) {
    if (!els.dialog) return;
    const platform = currentPlatform();
    const isInstalledNow = installed || isStandalone();
    const view = describeDialogState({
      isInstalled: isInstalledNow,
      hasPrompt: Boolean(deferredPrompt),
      promptState,
      platform
    });
    const installUrl = getInstallUrl(window.location ? window.location.origin : '');

    if (els.dialogTitle) els.dialogTitle.textContent = view.title;
    if (els.dialogDescription) els.dialogDescription.textContent = view.description;

    if (els.dialogStatus) {
      els.dialogStatus.textContent = view.statusText;
      els.dialogStatus.hidden = !view.statusText;
    }
    if (els.promptHint) {
      els.promptHint.hidden = !view.showPromptButton;
    }
    if (els.stepsList) {
      els.stepsList.replaceChildren();
      els.stepsList.hidden = !view.showSteps;
      if (view.showSteps) {
        const steps = buildInstallSteps(platform);
        steps.forEach((step, index) => {
          const li = document.createElement('li');
          li.className = 'install-step';
          const num = document.createElement('span');
          num.className = 'install-step-number';
          num.setAttribute('aria-hidden', 'true');
          num.textContent = String(index + 1);
          const copy = document.createElement('div');
          copy.className = 'install-step-copy';
          const strong = document.createElement('strong');
          if (step.shareIcon) {
            strong.append(document.createTextNode('Safari 메뉴에서 '), createShareIcon(), document.createTextNode(' 공유'));
          } else {
            strong.textContent = step.title;
          }
          const p = document.createElement('p');
          p.textContent = step.description;
          copy.append(strong, p);
          li.append(num, copy);
          els.stepsList.appendChild(li);
        });
      }
    }
    if (els.copyRow) {
      const showCopy = view.showCopyRow && Boolean(installUrl);
      els.copyRow.hidden = !showCopy;
      if (els.urlInput && showCopy) els.urlInput.value = installUrl;
    }
    if (els.copyStatus) {
      els.copyStatus.textContent = copyStatus;
      els.copyStatus.hidden = !copyStatus;
    }
    if (els.promptButton) {
      els.promptButton.hidden = !view.showPromptButton;
      els.promptButton.disabled = promptState === 'prompting';
    }
    if (els.closeAction) {
      els.closeAction.textContent = view.closeLabel;
    }
  }

  function render() {
    const els = elements();
    const isInstalledNow = installed || isStandalone();
    if (els.trigger) {
      els.trigger.hidden = isInstalledNow;
    }
    if (els.settingsRoot && els.settingsStatus && els.settingsButton) {
      const described = describeInstallState({
        standalone: isStandalone(),
        installed,
        platform: legacyPlatform(),
        canPrompt: Boolean(deferredPrompt)
      });
      els.settingsRoot.hidden = !described.visible;
      if (described.visible) {
        els.settingsStatus.textContent = described.message;
        els.settingsButton.textContent = described.buttonLabel;
        if (els.settingsGuide) els.settingsGuide.hidden = true;
      }
    }
    renderDialog(els);
  }

  function openDialog(opener) {
    const els = elements();
    if (!els.dialog) return;
    lastOpener = opener || els.trigger || null;
    copyStatus = '';
    renderDialog(els);
    if (typeof els.dialog.showModal === 'function') {
      if (!els.dialog.open) els.dialog.showModal();
    } else {
      els.dialog.setAttribute('open', '');
    }
  }

  function closeDialog() {
    const els = elements();
    if (!els.dialog) return;
    if (typeof els.dialog.close === 'function') {
      if (els.dialog.open) els.dialog.close();
    } else {
      els.dialog.removeAttribute('open');
    }
    restoreFocus(els);
  }

  function restoreFocus(els) {
    const target =
      lastOpener && !lastOpener.hidden && document.contains(lastOpener)
        ? lastOpener
        : els.trigger && !els.trigger.hidden
          ? els.trigger
          : document.getElementById('main-content');
    if (target && typeof target.focus === 'function') target.focus();
  }

  async function requestInstall() {
    if (!deferredPrompt || promptState === 'prompting') return;
    const promptEvent = deferredPrompt;
    deferredPrompt = null;
    promptState = 'prompting';
    render();
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      promptState = choice && choice.outcome === 'accepted' ? 'accepted' : 'dismissed';
      if (promptState === 'accepted') installed = true;
    } catch (_) {
      promptState = 'error';
    }
    render();
  }

  async function copyInstallUrl() {
    const els = elements();
    const installUrl = getInstallUrl(window.location ? window.location.origin : '');
    if (!installUrl) return;
    try {
      if (!navigatorRef || !navigatorRef.clipboard || typeof navigatorRef.clipboard.writeText !== 'function') {
        throw new Error('Clipboard unavailable');
      }
      await navigatorRef.clipboard.writeText(installUrl);
      copyStatus = '주소를 복사했어요. 브라우저 주소창에 붙여 넣어 주세요.';
    } catch (_) {
      if (els.urlInput) {
        els.urlInput.focus();
        els.urlInput.select();
      }
      copyStatus = '자동 복사를 사용할 수 없어요. 아래 주소를 길게 누르거나 선택해 복사해 주세요.';
    }
    renderDialog(els);
  }

  function init() {
    const els = elements();
    if (!els.trigger && !els.settingsRoot) return;

    if (window.isSecureContext && navigatorRef && 'serviceWorker' in navigatorRef) {
      navigatorRef.serviceWorker.register('sw.js').catch(() => {});
    }

    const platform = currentPlatform();
    window.addEventListener('beforeinstallprompt', (event) => {
      if (
        platform.os === 'ios' ||
        platform.inApp ||
        isStandalone() ||
        typeof event.prompt !== 'function'
      ) {
        return;
      }
      event.preventDefault();
      deferredPrompt = event;
      render();
    });

    window.addEventListener('appinstalled', () => {
      installed = true;
      deferredPrompt = null;
      promptState = 'accepted';
      render();
    });

    if (typeof window.matchMedia === 'function') {
      const mql = window.matchMedia(DISPLAY_MODE_QUERY);
      if (mql && typeof mql.addEventListener === 'function') {
        mql.addEventListener('change', render);
      }
    }
    window.addEventListener('pageshow', render);

    if (els.trigger) {
      els.trigger.addEventListener('click', () => (deferredPrompt ? requestInstall() : openDialog(els.trigger)));
    }
    if (els.settingsButton) {
      els.settingsButton.addEventListener('click', () => (deferredPrompt ? requestInstall() : openDialog(els.settingsButton)));
    }
    if (els.promptButton) {
      els.promptButton.addEventListener('click', requestInstall);
    }
    if (els.copyButton) {
      els.copyButton.addEventListener('click', copyInstallUrl);
    }
    if (els.urlInput) {
      els.urlInput.addEventListener('focus', () => els.urlInput.select());
    }
    for (const btn of els.closeButtons) {
      btn.addEventListener('click', closeDialog);
    }
    if (els.dialog) {
      els.dialog.addEventListener('cancel', () => {
        window.setTimeout(() => restoreFocus(elements()), 0);
      });
      els.dialog.addEventListener('click', (event) => {
        if (event.target === els.dialog) closeDialog();
      });
    }

    render();
  }

  api.openDialog = openDialog;
  document.addEventListener('DOMContentLoaded', init);
})(typeof window !== 'undefined' ? window : globalThis, typeof document !== 'undefined' ? document : undefined);
