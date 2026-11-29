'use strict';

document.addEventListener('DOMContentLoaded', () => {
  // 削除確認ダイアログ
  const confirmForms = document.querySelectorAll('form[data-confirm]');
  for (const form of confirmForms) {
    form.addEventListener('submit', (event) => {
      const message = form.getAttribute('data-confirm') || '実行してもよろしいですか？';
      if (!window.confirm(message)) {
        event.preventDefault();
      }
    });
  }

  // パスワード表示・非表示の切り替え（非表示＝斜線付き目、表示中＝目）
  const toggleButtons = document.querySelectorAll('button[data-toggle-password]');
  for (const button of toggleButtons) {
    button.addEventListener('click', () => {
      const targetId = button.getAttribute('data-toggle-password');
      const input = targetId ? document.getElementById(targetId) : null;
      const icon = button.querySelector('i');
      if (!input || !icon) return;

      const willShow = input.type === 'password';
      input.type = willShow ? 'text' : 'password';
      icon.classList.toggle('bi-eye', willShow);
      icon.classList.toggle('bi-eye-slash', !willShow);
      button.setAttribute('aria-label', willShow ? 'パスワードを隠す' : 'パスワードを表示');
    });
  }
});