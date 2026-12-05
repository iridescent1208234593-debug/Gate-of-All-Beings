/**
 * 用户名之后的两步：现有账号的密码页、未注册时的「游客 / 注册」提示。
 * 结构见 screens.html 的 #account-password 与 #account-missing，样式复用 .login。
 */

export function createPasswordScreen({ root, onSubmit, onBack }) {
  const events = new AbortController();
  const listen = (target, type, listener) => target.addEventListener(type, listener, { signal: events.signal });
  const form = root.querySelector('#password-form');
  const input = root.querySelector('#account-password');
  const errorEl = root.querySelector('#password-error');
  const field = root.querySelector('.login-field');
  if (!form || !input || !errorEl || !field) throw new Error('密码界面缺少必要的 DOM 结构');

  let submitting = false;
  const showError = (message) => {
    errorEl.textContent = message;
    errorEl.classList.add('is-visible');
    field.classList.add('is-invalid');
  };
  const clearError = () => {
    errorEl.textContent = '';
    errorEl.classList.remove('is-visible');
    field.classList.remove('is-invalid');
  };

  listen(form, 'submit', async (event) => {
    event.preventDefault();
    if (submitting) return;
    if (!input.value) {
      showError('请输入密码');
      input.focus();
      return;
    }
    submitting = true;
    clearError();
    try {
      await onSubmit(input.value);
    } catch (error) {
      submitting = false;
      showError(error && error.message ? error.message : '登录失败，请稍后再试');
      input.select();
    }
  });
  listen(input, 'input', () => field.classList.remove('is-invalid'));
  listen(root.querySelector('#password-back'), 'click', () => onBack());

  return {
    dispose() { events.abort(); },
    show() { root.classList.add('is-active'); root.setAttribute('aria-hidden', 'false'); },
    hide() { root.classList.remove('is-active'); root.setAttribute('aria-hidden', 'true'); },
    reset() { submitting = false; input.value = ''; clearError(); },
    focus() { input.focus(); },
  };
}

export function createMissingAccountScreen({ root, onRegister, onGuest, onBack }) {
  const events = new AbortController();
  const listen = (target, type, listener) => target.addEventListener(type, listener, { signal: events.signal });
  const nameEl = root.querySelector('#missing-name');
  let name = '';

  listen(root.querySelector('#missing-register'), 'click', () => onRegister(name));
  listen(root.querySelector('#missing-guest'), 'click', () => onGuest(name));
  listen(root.querySelector('#missing-back'), 'click', () => onBack());

  return {
    dispose() { events.abort(); },
    show() { root.classList.add('is-active'); root.setAttribute('aria-hidden', 'false'); },
    hide() { root.classList.remove('is-active'); root.setAttribute('aria-hidden', 'true'); },
    reset(value) { name = value; nameEl.textContent = value; },
    focus() { root.querySelector('#missing-guest').focus(); },
  };
}
