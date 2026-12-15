import type { Card } from './card.ts';

export function downloadCard(card: Card) {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 630;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Image export is not supported in this browser.');
  ctx.fillStyle = '#15372e';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = '#739488';
  ctx.lineWidth = 2;
  ctx.strokeRect(32, 32, 1136, 566);
  const draw = (value: string, y: number, font: string, color = '#f1f5db') => {
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.fillText(value, 80, y, 1040);
  };
  draw(card.code ? 'T3-VERIFIED BUILDER / QA PREVIEW (NOT VERIFIED)' : 'TEAMSEAL / TERMINAL 3', 108, 'bold 26px monospace', '#d5e4bb');
  draw('Looking for Teammate', 224, 'bold 79px Georgia, serif');
  draw(card.team, 301, 'bold 44px sans-serif');
  draw(`Open role: ${card.role}`, 380, '38px sans-serif');
  draw(`Key skills: ${card.skills}`, 446, '34px sans-serif');
  ctx.fillStyle = '#739488';
  ctx.fillRect(80, 500, 1040, 2);
  draw('X @terminal3io  /  Telegram @terminal3developer', 541, '24px monospace', '#d5e4bb');
  if (card.code) draw(`PUBLIC QA CODE: ${card.code}`, 573, '21px monospace', '#d5e4bb');
  const link = document.createElement('a');
  link.download = 'teamseal-looking-for-teammate.png';
  link.href = canvas.toDataURL('image/png');
  link.click();
}
