// Back office: photo upload. The browser makes the photo smaller (at most
// 1600 px, JPEG) before upload, so a 10 MB phone photo becomes about 300 KB.

for (const input of document.querySelectorAll('input[data-photo-upload]')) {
  const status = input.closest('section')?.querySelector('.photo-status');
  const say = (text) => {
    if (status) status.textContent = text;
  };

  input.addEventListener('change', async () => {
    const file = input.files && input.files[0];
    if (!file) return;
    input.disabled = true;
    say('Making the photo smaller…');
    try {
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
      if (!blob) throw new Error('The browser could not read this image.');

      say('Uploading…');
      const res = await fetch(input.dataset.photoUpload, {
        method: 'POST',
        headers: { 'Content-Type': 'image/jpeg', 'X-CSRF-Token': input.dataset.csrf },
        body: blob,
      });
      if (!res.ok) throw new Error(await res.text());
      say('Done.');
      location.reload();
    } catch (err) {
      say(`Upload failed: ${err.message}`);
      input.disabled = false;
    }
  });
}
