export function setupVoice(button, prompt, report) {
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Speech) {
    button.disabled = true;
    button.title = 'Браузер не поддерживает распознавание речи';
    return;
  }
  const recognition = new Speech();
  recognition.lang = 'ru-RU';
  recognition.onresult = e => {
    prompt.value = e.results[0][0].transcript.slice(0, prompt.maxLength);
    prompt.focus();
  };
  recognition.onerror = () => report('Голосовой ввод недоступен. Проверьте разрешение на микрофон.');
  recognition.onend = () => button.classList.remove('active');
  button.onclick = () => {
    if (button.classList.contains('active')) return recognition.stop();
    recognition.start();
    button.classList.add('active');
  };
}
