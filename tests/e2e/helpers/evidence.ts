import { Page } from '@playwright/test';

export interface FailureAnnotation {
  id: string;
  title: string;
  expected: string;
  actual: string;
  cycle: string;
  commit: string;
  targetSelector?: string;
}

/**
 * Injects a plain-language caption bar at the bottom of the viewport during
 * failing-evidence capture only. Never part of the DietDesk application.
 */
export async function showStepCaption(page: Page, stepText: string): Promise<void> {
  await page.evaluate((text) => {
    let bar = document.getElementById('__qa_step_caption__');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = '__qa_step_caption__';
      Object.assign(bar.style, {
        position: 'fixed',
        left: '24px',
        right: '24px',
        bottom: '20px',
        zIndex: '2147483646',
        background: '#14302A',
        color: '#FFFFFF',
        padding: '14px 20px',
        borderRadius: '10px',
        border: '2px solid #C98F0A',
        fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif',
        fontSize: '18px',
        fontWeight: '700',
        boxShadow: '0 8px 24px rgba(0,0,0,0.35)',
        textAlign: 'center',
      });
      document.body.appendChild(bar);
    }
    bar.textContent = `Step: ${text}`;
  }, stepText);
}

/**
 * Injects a red outline around the failing element (or whole viewport for 404s)
 * and a clear top banner showing Test ID, Expected, Actual, Cycle, and Commit
 * in plain words so a non-technical reviewer can immediately see the defect.
 */
export async function annotateFailure(page: Page, info: FailureAnnotation): Promise<void> {
  await page.evaluate((cfg) => {
    // Red outline around target element or full viewport
    if (cfg.targetSelector) {
      const el = document.querySelector(cfg.targetSelector) as HTMLElement | null;
      if (el) {
        el.style.outline = '5px solid #B3261E';
        el.style.outlineOffset = '4px';
      }
    } else {
      let frame = document.getElementById('__qa_fail_frame__');
      if (!frame) {
        frame = document.createElement('div');
        frame.id = '__qa_fail_frame__';
        Object.assign(frame.style, {
          position: 'fixed',
          inset: '6px',
          border: '6px solid #B3261E',
          borderRadius: '10px',
          pointerEvents: 'none',
          zIndex: '2147483645',
        });
        document.body.appendChild(frame);
      }
    }

    // Top plain-language banner
    let banner = document.getElementById('__qa_fail_banner__');
    if (!banner) {
      banner = document.createElement('div');
      banner.id = '__qa_fail_banner__';
      Object.assign(banner.style, {
        position: 'fixed',
        top: '16px',
        left: '24px',
        right: '24px',
        zIndex: '2147483647',
        background: '#FFF5F4',
        color: '#14302A',
        border: '3px solid #B3261E',
        borderRadius: '12px',
        padding: '16px 20px',
        fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif',
        fontSize: '16px',
        lineHeight: '1.45',
        boxShadow: '0 10px 28px rgba(0,0,0,0.28)',
      });
      document.body.appendChild(banner);
    }

    const esc = (s: string) =>
      s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

    banner.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:8px;">
        <div style="font-weight:800;font-size:18px;color:#B3261E;">
          FAILED CHECK · ${esc(cfg.id)} — ${esc(cfg.title)}
        </div>
        <div style="font-size:13px;font-weight:700;background:#B3261E;color:#FFFFFF;padding:4px 10px;border-radius:999px;">
          Cycle ${esc(cfg.cycle)} · Commit ${esc(cfg.commit)}
        </div>
      </div>
      <div style="margin-bottom:4px;"><strong>Expected:</strong> ${esc(cfg.expected)}</div>
      <div><strong>Actual:</strong> <span style="color:#B3261E;font-weight:700;">${esc(cfg.actual)}</span></div>
    `;
  }, info);
}
