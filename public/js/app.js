'use strict';

document.addEventListener('DOMContentLoaded', () => {
  // 削除確認ダイアログ（インライン onsubmit を使わずに制御）
  const confirmForms = document.querySelectorAll('form[data-confirm]');
  for (const form of confirmForms) {
    form.addEventListener('submit', (event) => {
      const message = form.getAttribute('data-confirm') || '実行してもよろしいですか？';
      if (!window.confirm(message)) {
        event.preventDefault();
      }
    });
  }

  // パスワード表示・非表示の切り替え（目のマーク）
  const toggleButtons = document.querySelectorAll('button[data-toggle-password]');
  for (const button of toggleButtons) {
    button.addEventListener('click', () => {
      const targetId = button.getAttribute('data-toggle-password');
      const input = targetId ? document.getElementById(targetId) : null;
      const icon = button.querySelector('i');
      if (!input || !icon) return;

      const isHidden = input.type === 'password';
      input.type = isHidden ? 'text' : 'password';
      icon.classList.toggle('bi-eye', !isHidden);
      icon.classList.toggle('bi-eye-slash', isHidden);
      button.setAttribute('aria-label', isHidden ? 'パスワードを隠す' : 'パスワードを表示');
    });
  }
});