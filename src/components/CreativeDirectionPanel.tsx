import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronUp, Sparkles, AlertTriangle, CheckCircle2, Film, Users, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../services/api';

interface CreativeDossierPayload {
  scriptId: number;
  creativeDirection: {
    genre: string;
    narrativeStructure: string;
    historicalPeriod: string;
    locations: string[];
    emotionalDirection: {
      openingTone: string;
      climaxTone: string;
      pacingTarget: string;
    };
    lightingStrategy: string;
    colorGradingStrategy: string;
    typographyVoice: string;
    editingRhythm: {
      avgShotTargetSec: number;
      transitionStyle: string;
      visualVarietyScore: number;
    };
    selectedTemplate: { id: string; name: string; family: string; matchScore: number; matchReason: string };
    selectedMotionProfile: { id: string; label: string; reason: string };
    selectedOpeningType: string;
    selectedOutroVariant: string;
    recommendedBgmTrack: string;
    recommendedThumbnailStyle: { id: string; name: string; layoutFamily: string; topicTone: string; reason: string };
    characterProfiles: Array<{
      id: string;
      name: string;
      role: string;
      clothing: string;
      source: string;
    }>;
    continuity: {
      score: number;
      summary: string;
      issues: Array<{ severity: string; category: string; message: string; recommendation: string }>;
    };
    rationale: string[];
  };
  thumbnailDirection: {
    styleId: string;
    styleName: string;
    layoutFamily: string;
    mainSubject: string;
    typographyHierarchy: { primaryHook: string; supportingKicker: string; yearTag: string | null };
    readabilityCheck: { mobileScore: number; status: string; notes: string[] };
    honestyCheck: { passed: boolean; misleadingRisk: string; note: string };
  };
  originality: {
    originalityScore: number;
    status: 'distinctive' | 'review_recommended' | 'high_similarity';
    comparedEpisodesCount: number;
    keyframesAnalyzed: number;
    dimensions: {
      imagery: number;
      keyframes: number;
      thumbnails: number;
      templates: number;
      transitions: number;
      narrationStructure: number;
      backgrounds: number;
    };
    flags: Array<{ severity: string; dimension: string; message: string }>;
    recommendations: string[];
  };
  i2vStatus: {
    enabled: boolean;
    configured: boolean;
    provider: string;
    mode: string;
    note: string;
    heroCandidates: Array<{ sceneIndex: number; role: string; reason: string }>;
  };
  latestRender: {
    jobId: string;
    status: string;
    graphicsEngineUsed: string | null;
    fallbackPercentage: number | null;
    renderQuality: string | null;
    audioStatus: string | null;
    productionReady: boolean | null;
  } | null;
}

function fmtLabel(val: string): string {
  return val.replace(/_/g, ' ');
}

function scoreColor(score: number): string {
  if (score >= 80) return 'text-emerald-700';
  if (score >= 60) return 'text-amber-700';
  return 'text-red-700';
}

export function CreativeDirectionPanel({ scriptId }: { scriptId: number }) {
  const [expanded, setExpanded] = useState(false);

  const { data, isLoading, error } = useQuery({
    queryKey: ['mb-creative-dossier', scriptId],
    queryFn: () => apiFetch<CreativeDossierPayload>(`/mb/scripts/${scriptId}/creative-dossier`),
    staleTime: 25_000,
    enabled: Boolean(scriptId),
  });

  if (isLoading) {
    return (
      <div className="rounded-xl border border-[#E2E6EC] bg-[#FFFDF7] px-3.5 py-2.5 text-[11px] text-[#64748B]">
        Analyzing story creative direction, continuity &amp; originality…
      </div>
    );
  }
  if (error || !data) {
    return null;
  }

  const { creativeDirection: cd, thumbnailDirection: td, originality: orig, i2vStatus: i2v, latestRender } = data;
  const simWarnings = [...cd.continuity.issues, ...orig.flags];

  return (
    <div className="rounded-xl border border-[#D4A754]/50 bg-[#FFFDF7] overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[#FAF6EC] transition-colors"
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0F172A]">
            <Sparkles className="w-3.5 h-3.5 text-[#B4832F]" />
            Creative Direction &amp; Originality Dashboard
          </span>
          <span className="text-[11px] text-[#475569] capitalize">
            {fmtLabel(cd.genre)} · {fmtLabel(cd.narrativeStructure)}
          </span>
          <span className={`text-[11px] font-semibold ${scoreColor(orig.originalityScore)}`}>
            Originality {orig.originalityScore}/100
          </span>
          <span className={`text-[11px] font-semibold ${scoreColor(cd.continuity.score)}`}>
            Continuity {cd.continuity.score}/100
          </span>
          {simWarnings.length > 0 && (
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-700">
              <AlertTriangle className="w-3 h-3" />
              {simWarnings.length} note{simWarnings.length > 1 ? 's' : ''}
            </span>
          )}
        </div>
        {expanded ? <ChevronUp className="w-4 h-4 text-[#64748B] shrink-0" /> : <ChevronDown className="w-4 h-4 text-[#64748B] shrink-0" />}
      </button>

      {expanded && (
        <div className="border-t border-[#E2E6EC] bg-white px-3.5 py-3 space-y-3 text-[11px] text-[#334155]">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {/* Creative Direction */}
            <div className="rounded-lg border border-[#E2E6EC] bg-[#F8FAFC] p-2.5 space-y-1">
              <div className="font-bold text-[#0F172A]">Creative Direction</div>
              <div><span className="text-[#64748B]">Genre:</span> <span className="capitalize font-medium">{fmtLabel(cd.genre)}</span></div>
              <div><span className="text-[#64748B]">Structure:</span> <span className="capitalize">{fmtLabel(cd.narrativeStructure)}</span></div>
              <div><span className="text-[#64748B]">Period:</span> {cd.historicalPeriod}</div>
              <div><span className="text-[#64748B]">Pacing:</span> {cd.emotionalDirection.pacingTarget} (~{cd.editingRhythm.avgShotTargetSec}s/shot · variety {cd.editingRhythm.visualVarietyScore}%)</div>
              <div><span className="text-[#64748B]">Opening / Outro:</span> {fmtLabel(cd.selectedOpeningType)} → {fmtLabel(cd.selectedOutroVariant)}</div>
              <div><span className="text-[#64748B]">BGM:</span> <span className="font-mono text-[10px]">{cd.recommendedBgmTrack}</span></div>
            </div>

            {/* Template & Motion */}
            <div className="rounded-lg border border-[#E2E6EC] bg-[#F8FAFC] p-2.5 space-y-1">
              <div className="font-bold text-[#0F172A]">Template, Motion &amp; Look</div>
              <div><span className="text-[#64748B]">Template:</span> <strong>{cd.selectedTemplate.name}</strong> ({cd.selectedTemplate.matchScore}/99)</div>
              <div><span className="text-[#64748B]">Motion Profile:</span> <strong>{cd.selectedMotionProfile.label}</strong></div>
              <div><span className="text-[#64748B]">Lighting:</span> <span className="capitalize">{cd.lightingStrategy}</span></div>
              <div><span className="text-[#64748B]">Typography:</span> {cd.typographyVoice}</div>
              <div><span className="text-[#64748B]">Locations:</span> {cd.locations.length > 0 ? cd.locations.slice(0, 3).join(', ') : 'Unspecified'}</div>
            </div>

            {/* Thumbnail Direction */}
            <div className="rounded-lg border border-[#E2E6EC] bg-[#F8FAFC] p-2.5 space-y-1">
              <div className="font-bold text-[#0F172A]">Thumbnail Design</div>
              <div><span className="text-[#64748B]">Style:</span> <strong>{td.styleName}</strong> ({fmtLabel(td.layoutFamily)})</div>
              <div><span className="text-[#64748B]">Primary Hook:</span> {td.typographyHierarchy.primaryHook || '—'}</div>
              <div>
                <span className="text-[#64748B]">Mobile Readability:</span>{' '}
                <strong className={scoreColor(td.readabilityCheck.mobileScore)}>
                  {td.readabilityCheck.mobileScore}/100 ({td.readabilityCheck.status})
                </strong>
              </div>
              <div className="flex items-center gap-1">
                {td.honestyCheck.passed ? (
                  <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                ) : (
                  <AlertTriangle className="w-3 h-3 text-red-600 shrink-0" />
                )}
                <span>Honesty: {td.honestyCheck.misleadingRisk} risk</span>
              </div>
            </div>

            {/* Character Consistency */}
            <div className="rounded-lg border border-[#E2E6EC] bg-[#F8FAFC] p-2.5 space-y-1">
              <div className="font-bold text-[#0F172A] flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-[#475569]" />
                Character Consistency ({cd.continuity.score}/100)
              </div>
              {cd.characterProfiles.length > 0 ? (
                <div className="space-y-0.5">
                  {cd.characterProfiles.slice(0, 3).map((ch) => (
                    <div key={ch.id} className="truncate">
                      <strong>{ch.name}</strong> <span className="text-[#64748B]">({ch.source.replace(/_/g, ' ')})</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-[#64748B]">Concept/system story — no forced generic protagonist.</div>
              )}
              <div className="text-[10px] text-[#475569]">{cd.continuity.summary}</div>
            </div>

            {/* Originality Breakdown */}
            <div className="rounded-lg border border-[#E2E6EC] bg-[#F8FAFC] p-2.5 space-y-1">
              <div className="font-bold text-[#0F172A] flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#475569]" />
                Originality Assessment
              </div>
              <div className="flex items-center justify-between">
                <span>Score vs {orig.comparedEpisodesCount} episode(s):</span>
                <strong className={scoreColor(orig.originalityScore)}>{orig.originalityScore}/100 ({fmtLabel(orig.status)})</strong>
              </div>
              <div className="grid grid-cols-2 gap-x-2 text-[10px] text-[#475569]">
                <span>Imagery: {orig.dimensions.imagery}</span>
                <span>Thumbnails: {orig.dimensions.thumbnails}</span>
                <span>Backgrounds: {orig.dimensions.backgrounds}</span>
                <span>Narration: {orig.dimensions.narrationStructure}</span>
                <span>Templates: {orig.dimensions.templates}</span>
                <span>Keyframes: {orig.dimensions.keyframes}</span>
              </div>
            </div>

            {/* Render Mode & Optional I2V */}
            <div className="rounded-lg border border-[#E2E6EC] bg-[#F8FAFC] p-2.5 space-y-1">
              <div className="font-bold text-[#0F172A] flex items-center gap-1.5">
                <Film className="w-3.5 h-3.5 text-[#475569]" />
                Rendering &amp; Optional I2V
              </div>
              {latestRender ? (
                <>
                  <div><span className="text-[#64748B]">Engine:</span> <strong>{latestRender.graphicsEngineUsed || 'sharp'}</strong> ({latestRender.renderQuality || 'n/a'})</div>
                  <div><span className="text-[#64748B]">HF Fallback:</span> <strong>{latestRender.fallbackPercentage ?? 0}%</strong></div>
                  <div><span className="text-[#64748B]">Production Ready:</span> {latestRender.productionReady === false ? <span className="text-red-700 font-semibold">No</span> : 'Yes'}</div>
                </>
              ) : (
                <div className="text-[#64748B]">No completed render yet.</div>
              )}
              <div className="pt-0.5 text-[10px] text-[#64748B]">
                AI I2V: <strong className={i2v.configured ? 'text-emerald-700' : 'text-[#475569]'}>{fmtLabel(i2v.mode)}</strong>
                {i2v.heroCandidates.length > 0 ? ` (${i2v.heroCandidates.length} hero scene candidate${i2v.heroCandidates.length > 1 ? 's' : ''})` : ''}
              </div>
            </div>
          </div>

          {/* Warnings & Actionable Recommendations */}
          {(simWarnings.length > 0 || orig.recommendations.length > 0) && (
            <div className="rounded-lg border border-amber-200/80 bg-amber-50/70 p-2.5 space-y-1">
              <div className="font-semibold text-amber-900 text-[11px]">Similarity Warnings &amp; Recommendations</div>
              {simWarnings.slice(0, 5).map((w, idx) => (
                <div key={idx} className="text-[10px] text-amber-800">• {w.message}</div>
              ))}
              {orig.recommendations.slice(0, 3).map((r, idx) => (
                <div key={`rec_${idx}`} className="text-[10px] text-[#334155]">→ {r}</div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
