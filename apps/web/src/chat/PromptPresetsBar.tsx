import { type MouseEvent, useId, useState } from 'react';
import { useEditor } from '../state/store';
import {
  buildPromptForProject,
  getPresetsByCategory,
  getProjectPromptContext,
  getRecommendedCategory,
  mergePromptDraft,
  PROMPT_PRESET_CATEGORIES,
  type PromptPresetCategory,
  type PromptPresetId,
} from './promptPresets';
import './promptPresets.css';

export type PromptPresetsBarProps = {
  draft: string;
  onSelect: (nextDraft: string) => void;
  disabled?: boolean;
};

export function PromptPresetsBar({ draft, onSelect, disabled = false }: PromptPresetsBarProps) {
  const project = useEditor((s) => s.project);
  const recommended = getRecommendedCategory(project);
  const ctx = getProjectPromptContext(project);
  const [selectedCategory, setSelectedCategory] = useState<PromptPresetCategory | null>(null);
  const [open, setOpen] = useState(true);
  const stripId = useId();

  const activeCategory = selectedCategory ?? recommended;
  const presets = getPresetsByCategory(activeCategory);
  const hasDraft = draft.trim().length > 0;

  function applyPreset(presetId: PromptPresetId, event: MouseEvent<HTMLButtonElement>) {
    const brief = buildPromptForProject(presetId, project);
    onSelect(mergePromptDraft(draft, brief));
    const textarea = event.currentTarget.closest('form')?.querySelector('textarea');
    if (textarea instanceof HTMLTextAreaElement) {
      textarea.focus();
    }
  }

  return (
    <section className="ms-presets" data-recommended={recommended} aria-label="Director prompt presets">
      <div className="ms-presets-bar">
        <button
          type="button"
          className="ms-presets-toggle"
          aria-expanded={open}
          aria-controls={stripId}
          onClick={() => setOpen((prev) => !prev)}
        >
          <span>{open ? '▾' : '▸'} Briefs</span>
          <span className="ms-presets-aspect">{ctx.aspect}</span>
        </button>
        <fieldset className="ms-presets-tabs" aria-label="Brief category">
          {PROMPT_PRESET_CATEGORIES.map((category) => {
            const isActive = category.id === activeCategory;
            const isRecommended = category.id === recommended;
            return (
              <button
                key={category.id}
                type="button"
                className="ms-presets-tab"
                aria-pressed={isActive}
                data-recommended={isRecommended ? 'true' : undefined}
                onClick={() => {
                  setSelectedCategory(category.id);
                  if (!open) setOpen(true);
                }}
              >
                {category.label}
              </button>
            );
          })}
        </fieldset>
      </div>
      {open && (
        <div id={stripId} className="ms-presets-strip">
          {presets.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="ms-presets-chip"
              disabled={disabled}
              title={hasDraft ? `${preset.description} (Appends to draft)` : preset.description}
              onClick={(event) => applyPreset(preset.id, event)}
            >
              {preset.label}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
