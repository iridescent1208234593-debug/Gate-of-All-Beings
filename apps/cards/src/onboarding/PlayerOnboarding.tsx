import { useEffect, useRef } from 'react';
import type { GateIdentity } from '../game/PlayerProfile';
import screens from './screens.html?raw';
import { createLoginScreen } from './login-screen';
import { createPasswordScreen, createMissingAccountScreen } from './account-screens';
import { createRaceTree } from './race-tree';
import { createRaceList } from './race-list';
import { createSpeciesConfirmation } from './species-confirmation';
import { createAppearanceChoice } from './appearance-choice';
import { createPlayerProfile } from './player-profile';
import { getRace } from './races';
import './onboarding.css';

export interface PlayerOnboardingProps {
  initialIdentity: GateIdentity;
  onComplete: (identity: GateIdentity, avatarBlob?: Blob | null) => Promise<unknown> | void;
  onExistingAccount: () => Promise<unknown> | void;
  /** 已登录的会馆账号，重建角色时跳过用户名/密码步骤。 */
  signedIn?: boolean;
  accountName?: string;
  onCancel: () => void;
}

/** 会馆注册页：本机连独立的会馆 dev 服务（固定 8089），正式站点切到会馆子域。 */
function huiguanAccountUrl() {
  const { protocol, hostname } = window.location;
  if (hostname === 'localhost' || hostname.includes(':') || /^\d+\.\d+\.\d+\.\d+$/.test(hostname)) {
    return `${protocol}//${hostname}:8089/`;
  }
  const parts = hostname.split('.');
  return parts.length >= 3 ? `${protocol}//huiguan.${parts.slice(1).join('.')}/` : '/huiguan/';
}

async function gateAccount(path: string, payload: object) {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    credentials: 'same-origin',
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || '网络异常，请稍后再试');
  return data;
}

async function accountHasIdentity() {
  try {
    const response = await fetch('/api/gate/identity', { credentials: 'same-origin' });
    const data = await response.json();
    return Boolean(data && data.logged_in && data.identity && data.identity.species_name);
  } catch {
    return false;
  }
}

/** Accepted prototype flow after the existing EntryGate; no second intro or global state. */
export function PlayerOnboarding({ initialIdentity, onComplete, onExistingAccount, onCancel, signedIn = false, accountName = '' }: PlayerOnboardingProps) {
  const host = useRef<HTMLDivElement>(null);
  const callbacks = useRef({ onComplete, onExistingAccount, onCancel });
  callbacks.current = { onComplete, onExistingAccount, onCancel };
  const initial = useRef(initialIdentity);

  useEffect(() => {
    const root = host.current!;
    root.innerHTML = screens;
    const profile = createPlayerProfile(initial.current);
    const events = new AbortController();
    const timers = new Set<number>();
    const later = (callback: () => void) => {
      const timer = window.setTimeout(() => { timers.delete(timer); callback(); }, 600);
      timers.add(timer);
    };
    const loginRoot = root.querySelector<HTMLElement>('#login')!;
    const passwordRoot = root.querySelector<HTMLElement>('#account-password')!;
    const missingRoot = root.querySelector<HTMLElement>('#account-missing')!;
    const treeRoot = root.querySelector<HTMLElement>('#race-tree')!;
    const listRoot = root.querySelector<HTMLElement>('#race-list')!;
    const appearanceRoot = root.querySelector<HTMLElement>('#appearance-choice')!;
    const sections = [loginRoot, passwordRoot, missingRoot, treeRoot, listRoot, appearanceRoot];
    let pendingName = '';
    const setAccessibleScreen = (current: HTMLElement) => {
      for (const section of sections) section.inert = section !== current;
    };
    const showLogin = () => {
      login.reset();
      loginRoot.classList.add('is-active');
      loginRoot.setAttribute('aria-hidden', 'false');
      setAccessibleScreen(loginRoot);
      later(() => login.focus());
    };
    const hideLogin = () => {
      loginRoot.classList.remove('is-active');
      loginRoot.setAttribute('aria-hidden', 'true');
    };
    const password = createPasswordScreen({ root: passwordRoot, async onSubmit(value: string) {
      const login = await gateAccount('/api/gate/login', { username: pendingName, password: value });
      password.hide();
      if (await accountHasIdentity()) { await callbacks.current.onExistingAccount(); return; }
      // 已登录但还没建过角色：直接选族，用户名用会馆昵称；名称留空会在保存时卡住
      if (!profile.getPlayerProfile().display_name.trim()) {
        profile.updatePlayerProfile({ display_name: login?.user?.name || pendingName });
      }
      later(() => { tree.show(); setAccessibleScreen(treeRoot); });
    }, onBack() {
      password.hide();
      later(showLogin);
    } });
    const missing = createMissingAccountScreen({ root: missingRoot,
      onRegister() { window.open(huiguanAccountUrl(), '_blank', 'noopener'); },
      onGuest(name: string) {
        profile.updatePlayerProfile({ display_name: name });
        missing.hide();
        later(() => { tree.show(); setAccessibleScreen(treeRoot); });
      },
      onBack() {
        missing.hide();
        later(showLogin);
      },
    });
    const login = createLoginScreen({ root: loginRoot, async onSubmit(name: string) {
      pendingName = name;
      let account: { exists?: boolean } = {};
      try {
        account = await gateAccount('/api/gate/account', { username: name });
      } catch {
        // 账号服务不可用时按未注册处理，不能把人堵在门口
      }
      hideLogin();
      if (account.exists) {
        password.reset();
        later(() => { password.show(); setAccessibleScreen(passwordRoot); password.focus(); });
        return;
      }
      missing.reset(name);
      later(() => { missing.show(); setAccessibleScreen(missingRoot); missing.focus(); });
    } });
    const tree = createRaceTree({ root: treeRoot, initialSelected: initial.current.avatar_frame_id, onSelect(frameId: string) {
      tree.hide();
      later(() => {
        list.reset(); list.setSelected(frameId); list.setCategory(getRace(frameId)?.category ?? null);
        list.show(); setAccessibleScreen(listRoot);
      });
    }, onBack() {
      if (signedIn) { callbacks.current.onCancel(); return; }
      tree.hide(); later(showLogin);
    } });
    const list = createRaceList({ root: listRoot, initialSelected: initial.current.avatar_frame_id,
      onConfirm(frameId: string) { species.open(frameId); },
      onBack() { list.hide(); later(() => { tree.show(); setAccessibleScreen(treeRoot); }); },
    });
    const species = createSpeciesConfirmation({ root, profile, onConfirm() {
      list.hide();
      later(() => { appearance.show(); setAccessibleScreen(appearanceRoot); });
    } });
    const appearance = createAppearanceChoice({ root: appearanceRoot, profile,
      getAvatarFrame: () => list.selected,
      onChoose: (identity: GateIdentity, blob: Blob | null) => callbacks.current.onComplete(identity, blob),
      onBack() { appearance.hide(); later(() => { list.show(); setAccessibleScreen(listRoot); }); },
    });
    root.querySelector<HTMLButtonElement>('#login-back')!.addEventListener('click', () => callbacks.current.onCancel(), { signal: events.signal });
    const username = root.querySelector<HTMLInputElement>('#username')!;
    username.value = initial.current.display_name || accountName;

    // Use the accepted 1920×1080 coordinate system without altering the document root.
    const resize = () => {
      const bounds = root.getBoundingClientRect();
      root.style.setProperty('--onboarding-unit', `${Math.min(bounds.width / 1920, bounds.height / 1080)}px`);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(root);
    resize();
    if (signedIn) {
      // 账号已登录：不再走用户名/密码，直接选族（名称沿用会馆昵称）
      if (!profile.getPlayerProfile().display_name.trim()) profile.updatePlayerProfile({ display_name: accountName || initial.current.display_name });
      tree.show(); setAccessibleScreen(treeRoot);
    } else {
      showLogin();
    }

    return () => {
      events.abort(); observer.disconnect();
      for (const timer of timers) window.clearTimeout(timer);
      tree.dispose(); list.dispose(); login.dispose(); password.dispose(); missing.dispose();
      appearance.dispose(); species.dispose(); profile.dispose();
      root.replaceChildren();
    };
  }, []);

  return <div ref={host} className="gate-onboarding" role="region" aria-label="众生之门玩家初始化" />;
}

export default PlayerOnboarding;
