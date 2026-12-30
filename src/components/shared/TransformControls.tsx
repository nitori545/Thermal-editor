import React from 'react';
import {
  FlipHorizontal,
  FlipVertical,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { TransformOp } from '../../utils/workspaceOps';

interface TransformControlsProps {
  disabled?: boolean;
  compact?: boolean;
  onTransform: (op: TransformOp) => void;
}

export const TransformControls: React.FC<TransformControlsProps> = ({
  disabled = false,
  compact = false,
  onTransform,
}) => {
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-4 gap-1.5">
        <button
          type="button"
          disabled={disabled}
          onClick={() => onTransform('rot_ccw')}
          title="Rotate 90° Counter-Clockwise"
          className="flex items-center justify-center gap-1 py-2 text-xs bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded transition-colors disabled:opacity-40 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          {!compact && <span>90°</span>}
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => onTransform('rot_cw')}
          title="Rotate 90° Clockwise"
          className="flex items-center justify-center gap-1 py-2 text-xs bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded transition-colors disabled:opacity-40 cursor-pointer"
        >
          <RotateCw className="w-3.5 h-3.5" />
          {!compact && <span>90°</span>}
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => onTransform('flip_h')}
          title="Flip Horizontal"
          className="flex items-center justify-center py-2 text-xs bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded transition-colors disabled:opacity-40 cursor-pointer"
        >
          <FlipHorizontal className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => onTransform('flip_v')}
          title="Flip Vertical"
          className="flex items-center justify-center py-2 text-xs bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded transition-colors disabled:opacity-40 cursor-pointer"
        >
          <FlipVertical className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          disabled={disabled}
          onClick={() => onTransform('smooth')}
          className="flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded transition-colors disabled:opacity-40 cursor-pointer"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span>{compact ? 'Denoise' : 'Denoise Smooth'}</span>
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => onTransform('sharpen')}
          className="flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded transition-colors disabled:opacity-40 cursor-pointer"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>{compact ? 'Sharpen' : 'Edge Sharpen'}</span>
        </button>
      </div>
    </div>
  );
};
