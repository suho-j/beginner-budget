/* beginner-budget-app install.js
   홈 화면에 추가(PWA 설치) 안내: 설정 탭 한 곳에만 조용히 둔다.
   - Android/Chrome: beforeinstallprompt를 잡아 버튼 클릭 시 설치 프롬프트를 띄운다.
   - iOS Safari: 프로그래밍 설치가 불가능해 공유 메뉴 안내 문구를 보여준다.
   - standalone 실행 중이거나 설치가 끝나면(appinstalled) 안내를 숨긴다. */
(function (window, document) {
  'use strict';

  function detectPlatform(userAgent) {
    const ua = typeof userAgent === 'string' ? userAgent : '';
    if (/iphone|ipad|ipod/i.test(ua)) return 'ios';
    if (/android/i.test(ua)) return 'android';
    return 'other';
  }

  function describeInstallState(state = {}) {
    if (state.standalone || state.installed) {
      return { status: 'installed', visible: false, showGuide: false, message: '', buttonLabel: '홈 화면에 추가' };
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

  const api = { detectPlatform, describeInstallState };
  window.BudgetInstall = api;

  /* ---------- 브라우저 UI (Node 테스트 환경에서는 건너뜀) ---------- */
  if (!document || typeof document.getElementById !== 'function') return;

  const navigatorRef = typeof navigator !== 'undefined' ? navigator : null;
  let deferredPrompt = null;
  let installed = false;
  let guideOpen = false;

  function isStandalone() {
    if (typeof window.matchMedia === 'function'
      && window.matchMedia('(display-mode: standalone)').matches) return true;
    return Boolean(navigatorRef && navigatorRef.standalone);
  }

  function platform() {
    if (!navigatorRef) return 'other';
    const detected = detectPlatform(navigatorRef.userAgent || '');
    if (detected !== 'ios' && /macintosh/i.test(navigatorRef.userAgent || '')
      && typeof navigatorRef.maxTouchPoints === 'number' && navigatorRef.maxTouchPoints > 1) return 'ios';
    return detected;
  }

  function control() {
    if (typeof document.querySelector !== 'function') return null;
    const root = document.querySelector('[data-install-control]');
    if (!root) return null;
    return {
      root,
      status: root.querySelector('[data-install-status]'),
      button: root.querySelector('[data-install-button]'),
      guide: root.querySelector('[data-install-guide]')
    };
  }

  function render() {
    const found = control();
    if (!found || !found.status || !found.button) return;
    const described = describeInstallState({
      standalone: isStandalone(),
      installed,
      platform: platform(),
      canPrompt: Boolean(deferredPrompt)
    });
    found.root.hidden = !described.visible;
    if (!described.visible) return;
    found.status.textContent = described.message;
    found.button.textContent = described.buttonLabel;
    if (found.guide) found.guide.hidden = !(described.showGuide && guideOpen);
  }

  async function onButtonClick() {
    const described = describeInstallState({
      standalone: isStandalone(),
      installed,
      platform: platform(),
      canPrompt: Boolean(deferredPrompt)
    });
    if (described.status === 'prompt' && deferredPrompt) {
      const promptEvent = deferredPrompt;
      deferredPrompt = null;
      try {
        await promptEvent.prompt();
        const choice = await promptEvent.userChoice;
        if (choice && choice.outcome === 'accepted') installed = true;
      } catch (_) { /* 프롬프트 실패 시 안내 문구로 되돌린다 */ }
      render();
      return;
    }
    if (described.showGuide) {
      guideOpen = !guideOpen;
      render();
    }
  }

  function init() {
    const found = control();
    if (!found) return;
    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      deferredPrompt = event;
      render();
    });
    window.addEventListener('appinstalled', () => {
      installed = true;
      deferredPrompt = null;
      render();
    });
    if (found.button) found.button.addEventListener('click', onButtonClick);
    render();
  }

  document.addEventListener('DOMContentLoaded', init);
})(typeof window !== 'undefined' ? window : globalThis, typeof document !== 'undefined' ? document : undefined);
