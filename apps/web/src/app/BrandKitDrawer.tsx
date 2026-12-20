import { useEffect, useState } from 'react';
import { useEditor } from '../state/store';
import {
  BRAND_COLOR_FIELDS,
  type BrandColorRole,
  type BrandColors,
  buildApplyBrandColorsCommands,
  buildApplyTypeScaleCommands,
  contrastRatio,
  DEFAULT_BRAND_COLORS,
  formatContrastRatio,
  hasTypographyTarget,
  isValidHex,
  normalizeHex,
  STARTER_PALETTES,
  TYPE_SCALE,
  type TypeRole,
  typeSizeForPreset,
  wcagBadge,
} from './brandKit';
import './brandKit.css';

type ContrastCheck = {
  id: string;
  label: string;
  fg: string;
  bg: string;
};

function badgeClassName(grade: ReturnType<typeof wcagBadge>): string {
  if (grade === 'AAA') return 'ms-bk-badge is-aaa';
  if (grade === 'AA') return 'ms-bk-badge is-aa';
  if (grade === 'AA Large') return 'ms-bk-badge is-large';
  return 'ms-bk-badge is-fail';
}

function previewFontSize(px: number): number {
  return Math.max(10, Math.round(px * 0.32));
}

function samePalette(a: BrandColors, b: BrandColors): boolean {
  return BRAND_COLOR_FIELDS.every(({ role }) => a[role].toLowerCase() === b[role].toLowerCase());
}

export function BrandKitDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const project = useEditor((s) => s.project);
  const selection = useEditor((s) => s.selection);
  const [colors, setColors] = useState<BrandColors>(DEFAULT_BRAND_COLORS);
  const [drafts, setDrafts] = useState<BrandColors>(DEFAULT_BRAND_COLORS);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const preset = project?.preset ?? '16:9';
  const altPreset = preset === '16:9' ? '9:16' : '16:9';
  const hasInvalidHex = BRAND_COLOR_FIELDS.some(({ role }) => !isValidHex(drafts[role]));
  const colorCommands = project && !hasInvalidHex ? buildApplyBrandColorsCommands(project, colors) : [];
  const canApplyType = project ? hasTypographyTarget(project, selection) : false;

  const checks: ContrastCheck[] = [
    { id: 'text-bg', label: 'Text on Background', fg: colors.text, bg: colors.background },
    { id: 'text-surface', label: 'Text on Surface', fg: colors.text, bg: colors.surface },
    { id: 'accent-bg', label: 'Accent on Background', fg: colors.accent, bg: colors.background },
  ];

  function selectPalette(paletteColors: BrandColors) {
    setColors(paletteColors);
    setDrafts(paletteColors);
    setStatus(null);
  }

  function updatePicker(role: BrandColorRole, value: string) {
    const normalized = normalizeHex(value);
    if (!normalized) return;
    setColors((prev) => ({ ...prev, [role]: normalized }));
    setDrafts((prev) => ({ ...prev, [role]: normalized }));
    setStatus(null);
  }

  function updateHexInput(role: BrandColorRole, raw: string) {
    setDrafts((prev) => ({ ...prev, [role]: raw }));
    setStatus(null);
    if (isValidHex(raw)) {
      const normalized = normalizeHex(raw);
      if (normalized) setColors((prev) => ({ ...prev, [role]: normalized }));
    }
  }

  async function applyBrandColors() {
    if (!project || hasInvalidHex || colorCommands.length === 0) return;
    setBusy(true);
    const result = await useEditor.getState().dispatch(colorCommands, 'Apply brand colors');
    setBusy(false);
    if (result.ok) {
      const count = colorCommands.length;
      setStatus(`Applied brand colors to ${count} ${count === 1 ? 'clip' : 'clips'}.`);
    } else {
      setStatus(result.error ?? 'Could not apply brand colors.');
    }
  }

  async function applyTypeScale(role: TypeRole, label: string) {
    if (!project) return;
    const commands = buildApplyTypeScaleCommands(project, selection, role);
    if (commands.length === 0) {
      setStatus(`Selected clip already matches ${label}.`);
      return;
    }
    setBusy(true);
    const result = await useEditor.getState().dispatch(commands, `Apply ${label} type scale`);
    setBusy(false);
    if (result.ok) {
      const count = commands.length;
      setStatus(`Applied ${label} scale to ${count} ${count === 1 ? 'clip' : 'clips'}.`);
    } else {
      setStatus(result.error ?? `Could not apply ${label} scale.`);
    }
  }

  return (
    <aside
      id="ms-brand-kit-drawer"
      className="ms-bk-drawer"
      role="dialog"
      aria-label="Brand Kit"
      aria-modal="false"
    >
      <header className="ms-bk-header">
        <div>
          <h2>Brand Kit</h2>
          <p className="ms-bk-subtitle">Color contrast &amp; {preset} type scale</p>
        </div>
        <button type="button" className="ms-bk-close" aria-label="Close Brand Kit" onClick={onClose}>
          ×
        </button>
      </header>

      <div className="ms-bk-body">
        <section className="ms-bk-section" aria-labelledby="ms-bk-palettes-title">
          <h3 id="ms-bk-palettes-title">Starter Palettes</h3>
          <div className="ms-bk-palettes">
            {STARTER_PALETTES.map((palette) => {
              const active = samePalette(colors, palette.colors);
              return (
                <button
                  key={palette.id}
                  type="button"
                  className={active ? 'ms-bk-palette is-active' : 'ms-bk-palette'}
                  aria-pressed={active}
                  onClick={() => selectPalette(palette.colors)}
                >
                  <span className="ms-bk-swatches" aria-hidden="true">
                    <i style={{ background: palette.colors.background }} />
                    <i style={{ background: palette.colors.surface }} />
                    <i style={{ background: palette.colors.text }} />
                    <i style={{ background: palette.colors.accent }} />
                    <i style={{ background: palette.colors.highlight }} />
                  </span>
                  <span>{palette.name}</span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="ms-bk-section" aria-labelledby="ms-bk-colors-title">
          <h3 id="ms-bk-colors-title">Brand Colors</h3>
          <div className="ms-bk-colors">
            {BRAND_COLOR_FIELDS.map(({ role, label }) => {
              const invalid = !isValidHex(drafts[role]);
              return (
                <div key={role} className="ms-bk-color-row">
                  <input
                    type="color"
                    aria-label={`${label} color picker`}
                    value={colors[role]}
                    onChange={(event) => updatePicker(role, event.target.value)}
                  />
                  <span className="ms-bk-color-label">{label}</span>
                  <input
                    type="text"
                    className={invalid ? 'ms-bk-hex is-invalid' : 'ms-bk-hex'}
                    aria-label={`${label} hex`}
                    aria-invalid={invalid}
                    value={drafts[role]}
                    maxLength={7}
                    spellCheck={false}
                    onChange={(event) => updateHexInput(role, event.target.value)}
                  />
                </div>
              );
            })}
          </div>

          <fieldset className="ms-bk-checks" aria-label="WCAG contrast checks">
            {checks.map((check) => {
              const ratio = contrastRatio(check.fg, check.bg);
              const grade = wcagBadge(ratio);
              return (
                <div key={check.id} className="ms-bk-check" data-testid={`contrast-${check.id}`}>
                  <span className="ms-bk-aa" style={{ color: check.fg, background: check.bg }}>
                    Aa
                  </span>
                  <div className="ms-bk-check-info">
                    <span>{check.label}</span>
                    <strong>{formatContrastRatio(ratio)}</strong>
                  </div>
                  <span className={badgeClassName(grade)}>{grade}</span>
                </div>
              );
            })}
          </fieldset>

          <button
            type="button"
            className="ms-bk-apply-all"
            disabled={!project || hasInvalidHex || colorCommands.length === 0 || busy}
            onClick={() => void applyBrandColors()}
          >
            Apply Brand Colors to Project
          </button>
          {project && !hasInvalidHex && colorCommands.length === 0 && (
            <p className="ms-bk-hint">All unlocked motion clips already match these brand colors.</p>
          )}
        </section>

        <section className="ms-bk-section" aria-labelledby="ms-bk-type-title">
          <div className="ms-bk-section-head">
            <h3 id="ms-bk-type-title">Typography Scale</h3>
            <span className="ms-bk-preset-pill">{preset}</span>
          </div>
          {!canApplyType && (
            <p className="ms-bk-hint">
              Select a text clip (Type Text, Checkbox, Pill, or UI Panel) to apply a scale.
            </p>
          )}
          <div className="ms-bk-type-list">
            {TYPE_SCALE.map((scale) => {
              const size = typeSizeForPreset(scale, preset);
              const altSize = typeSizeForPreset(scale, altPreset);
              return (
                <article key={scale.role} className="ms-bk-type-card">
                  <div className="ms-bk-type-meta">
                    <div>
                      <strong>{scale.label}</strong>
                      <span className="ms-bk-type-dims">
                        {size} px · w{scale.fontWeight} · {scale.letterSpacing >= 0 ? '+' : ''}
                        {scale.letterSpacing} px
                      </span>
                    </div>
                    <span className="ms-bk-type-alt">
                      {altPreset}: {altSize} px
                    </span>
                  </div>
                  <div
                    className="ms-bk-type-preview"
                    style={{
                      color: colors.text,
                      background: colors.background,
                      fontSize: `${previewFontSize(size)}px`,
                      fontWeight: Number(scale.fontWeight),
                      letterSpacing: `${scale.letterSpacing * 0.32}px`,
                    }}
                  >
                    {scale.sampleText}
                  </div>
                  <div className="ms-bk-type-footer">
                    <span className="ms-bk-type-desc">{scale.description}</span>
                    <button
                      type="button"
                      className="ms-bk-apply-type"
                      disabled={!project || !canApplyType || busy}
                      aria-label={`Apply ${scale.label} to Selected Clip`}
                      onClick={() => void applyTypeScale(scale.role, scale.label)}
                    >
                      Apply to Selected Clip
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {status && (
          <p className="ms-bk-status" role="status">
            {status}
          </p>
        )}
      </div>
    </aside>
  );
}
