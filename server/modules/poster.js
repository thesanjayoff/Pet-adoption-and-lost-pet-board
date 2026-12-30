/**
 * Printable Lost-Pet Poster (PDF + QR code) & WhatsApp live-status share card (SVG).
 */
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import fs from 'node:fs';
import path from 'node:path';
import { APP_CONFIG, RUNTIME, UPLOADS_DIR } from '../config.js';

export function postLiveUrl(postId) {
  return `${RUNTIME.PUBLIC_BASE_URL.replace(/\/$/, '')}/#post/${encodeURIComponent(postId)}`;
}

export async function generatePosterPdf(post, photoRow = null) {
  const url = postLiveUrl(post.id);
  const qrDataUrl = await QRCode.toDataURL(url, { width: 240, margin: 1, errorCorrectionLevel: 'M' });
  const qrBuffer = Buffer.from(qrDataUrl.split(',')[1], 'base64');

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 36 });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const statusBannerColor =
      post.status === 'reunited' || post.status === 'adopted'
        ? '#0F5C4D'
        : post.type === 'lost'
          ? '#C8553D'
          : '#B86B00';

    // Top urgent header bar
    doc.rect(0, 0, doc.page.width, 96).fill(statusBannerColor);
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(34);
    const headline =
      post.status === 'reunited'
        ? 'REUNITED'
        : post.status === 'adopted'
          ? 'ADOPTED'
          : `${post.type.toUpperCase()} ${(post.species || 'PET').toUpperCase()}`;
    doc.text(headline, 36, 22, { align: 'center', width: doc.page.width - 72 });
    doc.font('Helvetica').fontSize(12);
    doc.text(`${APP_CONFIG.APP_NAME}  •  Live status: ${post.status.toUpperCase()}  •  Updated: ${String(post.last_confirmed_at || post.updated_at).slice(0, 10)}`, 36, 66, {
      align: 'center',
      width: doc.page.width - 72,
    });

    // Title
    doc.fillColor('#1A1D1A').font('Helvetica-Bold').fontSize(22);
    doc.text(post.title_en, 36, 118, { align: 'center', width: doc.page.width - 72 });

    // Photo (if available and not hidden)
    let y = 160;
    if (photoRow && !post.photos_hidden_at && photoRow.filename) {
      const candidate = path.join(UPLOADS_DIR, photoRow.filename);
      const demoCandidate = path.join(process.cwd(), 'public', photoRow.url.replace(/^\//, ''));
      const photoPath = fs.existsSync(candidate) ? candidate : fs.existsSync(demoCandidate) ? demoCandidate : null;
      if (photoPath && /\.(png|jpe?g)$/i.test(photoPath)) {
        try {
          doc.rect(128, y, 340, 260).stroke('#DDD5C7');
          doc.image(photoPath, 132, y + 4, { fit: [332, 252], align: 'center', valign: 'center' });
          y += 280;
        } catch {
          y += 12;
        }
      }
    }

    // Approximate details (NEVER exposes exact home address or phone number)
    doc.font('Helvetica-Bold').fontSize(13).fillColor('#0F5C4D').text('Details (Approximate Area Only)', 36, y);
    y += 22;
    doc.font('Helvetica').fontSize(12).fillColor('#1A1D1A');
    const lines = [
      `Species / Breed: ${post.species}${post.breed_mix ? ` — ${post.breed_mix}` : ''}`,
      `Size / Sex / Age: ${post.size || 'Unknown'}  •  ${post.sex || 'Unknown'}  •  ${post.age_approx || 'Unknown'}`,
      `Colours & Markings: ${post.colours || '-'} ${post.markings ? `(${post.markings})` : ''}`,
      `Area (approx.): ${post.area_label || post.area_id} (exact address protected)`,
      `Last seen / posted: ${String(post.last_seen_at || '').slice(0, 16).replace('T', ' ')}`,
      `Behaviour: ${post.behaviour === 'scared' ? 'SHY / SCARED — DO NOT CHASE' : post.behaviour || 'Unknown'}`,
    ];
    for (const line of lines) {
      doc.text(line, 36, y, { width: 350 });
      y += 20;
    }

    // QR Code on right
    doc.image(qrBuffer, 415, y - 125, { width: 140, height: 140 });
    doc.font('Helvetica-Bold').fontSize(10).fillColor('#0F5C4D').text('SCAN FOR LIVE STATUS', 405, y + 18, { width: 160, align: 'center' });
    doc.font('Helvetica').fontSize(9).fillColor('#525A52').text('Always check live status before forwarding.', 405, y + 32, { width: 160, align: 'center' });

    y += 26;
    doc.font('Helvetica').fontSize(11).fillColor('#1A1D1A').text(post.description_en.slice(0, 420), 36, y, { width: doc.page.width - 72 });
    y += 74;

    // Anti-scam safety box
    doc.rect(36, y, doc.page.width - 72, 68).fill('#FFF3E6').stroke('#E5B887');
    doc.fillColor('#7A3E00').font('Helvetica-Bold').fontSize(11).text('SAFETY & ANTI-SCAM NOTICE', 48, y + 10);
    doc.font('Helvetica').fontSize(10).fillColor('#4D2B00').text(
      '• Contact the poster ONLY through the verified board relay by scanning the QR code.\n' +
      '• NEVER pay anyone to return a pet, courier fee, or deposit link.\n' +
      '• Meet in a public place and verify ownership using vet records or hidden details.',
      48,
      y + 26,
      { width: doc.page.width - 96 }
    );

    // Note about Tamil fonts in PDFKit standard Helvetica
    doc.fontSize(8).fillColor('#525A52').text(
      `Tamil & English interactive poster available in the browser print view: ${url}  |  No personal phone number is printed on public flyers to prevent harassment and scams.`,
      36,
      doc.page.height - 54,
      { width: doc.page.width - 72, align: 'center' }
    );

    doc.end();
  });
}

function escapeXml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Generate a lightweight SVG share card showing live status & last-updated date
 * so stale WhatsApp forwards are immediately corrected.
 */
export function generateShareCardSvg(post) {
  const isClosed = ['reunited', 'adopted', 'closed', 'expired'].includes(post.status);
  const bg = post.status === 'reunited' || post.status === 'adopted' ? '#0F5C4D' : post.type === 'lost' ? '#C8553D' : '#B86B00';
  const lastUpdated = String(post.last_confirmed_at || post.updated_at).slice(0, 10);
  const title = escapeXml((post.title_en || '').slice(0, 42));
  const titleTa = escapeXml((post.title_ta || '').slice(0, 42));
  const area = escapeXml(post.area_label || post.area_id);
  const statusLabel = escapeXml(post.status.toUpperCase());
  const url = escapeXml(postLiveUrl(post.id));
  const badgeNote = isClosed
    ? 'DO NOT FORWARD AS ACTIVE — STATUS UPDATED'
    : 'CHECK LIVE LINK BEFORE SHARING OR PAYING NOTHING';

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="900" height="500" viewBox="0 0 900 500">
  <rect width="900" height="500" fill="#FBF8F3"/>
  <rect width="900" height="120" fill="${bg}"/>
  <text x="48" y="56" font-family="system-ui, sans-serif" font-size="38" font-weight="800" fill="#FFFFFF">${escapeXml(post.type.toUpperCase())} • ${statusLabel}</text>
  <text x="48" y="96" font-family="system-ui, sans-serif" font-size="20" fill="#F5F5F0">${escapeXml(APP_CONFIG.APP_NAME)} (${escapeXml(APP_CONFIG.APP_NAME_TA)})  •  Last confirmed: ${escapeXml(lastUpdated)}</text>
  <text x="48" y="185" font-family="system-ui, sans-serif" font-size="34" font-weight="700" fill="#1A1D1A">${title}</text>
  <text x="48" y="232" font-family="system-ui, sans-serif" font-size="24" fill="#0F5C4D">${titleTa}</text>
  <text x="48" y="285" font-family="system-ui, sans-serif" font-size="22" fill="#525A52">Approx. area: ${area}  •  Species: ${escapeXml(post.species)}</text>
  <rect x="48" y="325" width="804" height="66" rx="10" fill="#FFF3E6" stroke="#E5B887" stroke-width="2"/>
  <text x="72" y="365" font-family="system-ui, sans-serif" font-size="20" font-weight="700" fill="#7A3E00">${badgeNote}</text>
  <text x="48" y="438" font-family="system-ui, sans-serif" font-size="18" fill="#1A1D1A">Contact only via board relay • Never pay anyone to return or adopt a pet.</text>
  <text x="48" y="470" font-family="system-ui, sans-serif" font-size="17" fill="#0F5C4D">${url}</text>
</svg>`;
}
