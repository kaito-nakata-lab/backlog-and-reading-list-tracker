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
});