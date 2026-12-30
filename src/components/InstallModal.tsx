import React, { useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileCode2,
  HardDriveDownload,
  Laptop,
  MonitorDown,
  Share,
} from 'lucide-react';
import { downloadPcInstallerZip, downloadStandaloneHtml } from '../utils/pcInstaller';
import { ModalShell } from './shared/ModalShell';

interface InstallModalProps {
  isOpen: boolean;
  onClose: () => void;
  isInstallable: boolean;
  isInstalled: boolean;
  isIOS: boolean;
  onInstallPwa: () => Promise<boolean>;
  onToast: (msg: string) => void;
}

export const InstallModal: React.FC<InstallModalProps> = ({
  isOpen,
  onClose,
  isInstallable,
  isInstalled,
  isIOS,
  onInstallPwa,
  onToast,
}) => {
  const [busyAction, setBusyAction] = useState<'html' | 'pc' | 'pwa' | null>(null);

  const handleDownloadHtml = async () => {
    setBusyAction('html');
    try {
      await downloadStandaloneHtml();
      onToast('Downloaded standalone Fluke_Thermal_Studio.html');
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : 'Failed to export standalone HTML'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadPcZip = async () => {
    setBusyAction('pc');
    try {
      await downloadPcInstallerZip();
      onToast('Downloaded Fluke_Thermal_Studio_PC_Installer.zip');
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : 'Failed to build PC installer package'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleInstallPwa = async () => {
    setBusyAction('pwa');
    try {
      const accepted = await onInstallPwa();
      if (accepted) {
        onToast('Fluke Thermal Studio installed as a desktop app');
        onClose();
      }
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      titleId="install-modal-title"
      title={
        <>
          <Laptop className="w-4 h-4 text-amber-500 shrink-0" />
          <span>Offline HTML App &amp; PC Installer</span>
        </>
      }
      maxWidthClass="max-w-2xl"
    >
      <div className="p-6 space-y-4 text-sm">
        {/* Option 1: Standalone Single-File HTML */}
        <div className="p-4 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
              <FileCode2 className="w-4 h-4 text-amber-500 shrink-0" />
              <span>Standalone Single-File HTML</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Self-contained <span className="font-mono">Fluke_Thermal_Studio.html</span> with all
              radiometry, .is2 parser/writer, batch tools, and report engine bundled inside. Double-click
              on any computer to run 100% offline.
            </p>
          </div>
          <button
            type="button"
            onClick={handleDownloadHtml}
            disabled={busyAction !== null}
            className="px-4 py-2 text-xs font-semibold bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 rounded transition-colors flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            {busyAction === 'html' ? 'Preparing...' : 'Download .HTML'}
          </button>
        </div>

        {/* Option 2: PC Installer Bundle (.zip) */}
        <div className="p-4 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
              <HardDriveDownload className="w-4 h-4 text-sky-500 shrink-0" />
              <span>PC Installer Package (Windows / Mac / Linux)</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Downloads <span className="font-mono">Fluke_Thermal_Studio_PC_Installer.zip</span>{' '}
              containing the offline HTML app, <span className="font-mono">Install_Windows_PC.bat</span>{' '}
              (creates Desktop &amp; Start Menu app-window shortcuts + uninstaller), and{' '}
              <span className="font-mono">Install_Mac_Linux.sh</span>.
            </p>
          </div>
          <button
            type="button"
            onClick={handleDownloadPcZip}
            disabled={busyAction !== null}
            className="px-4 py-2 text-xs font-semibold bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-950 disabled:opacity-60 rounded transition-colors flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <MonitorDown className="w-3.5 h-3.5" />
            {busyAction === 'pc' ? 'Packaging...' : 'Download PC Installer'}
          </button>
        </div>

        {/* Option 3: Browser Desktop App (PWA) */}
        <div className="p-4 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B0E17] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
              {isInstalled ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
              ) : (
                <Laptop className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
              )}
              <span>Browser Desktop App (PWA)</span>
            </div>
            {isInstalled ? (
              <p className="text-xs text-emerald-600 dark:text-emerald-400">
                Running in standalone installed app mode with offline service-worker cache active.
              </p>
            ) : isInstallable ? (
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Install directly through your browser as a standalone desktop window with offline support.
              </p>
            ) : isIOS ? (
              <p className="text-xs text-slate-600 dark:text-slate-400 flex items-center gap-1.5 flex-wrap">
                <span>Tap</span>
                <Share className="w-3.5 h-3.5 inline text-sky-500" />
                <span>Share, then choose &ldquo;Add to Home Screen&rdquo;.</span>
              </p>
            ) : (
              <p className="text-xs text-slate-600 dark:text-slate-400">
                If running inside an embedded preview or unsupported browser, use the Standalone
                HTML or PC Installer options above to install locally on your computer.
              </p>
            )}
          </div>

          {isInstallable && (
            <button
              type="button"
              onClick={handleInstallPwa}
              disabled={busyAction !== null}
              className="px-4 py-2 text-xs font-semibold border border-amber-500 text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {busyAction === 'pwa' ? 'Installing...' : 'Install Desktop App'}
            </button>
          )}
        </div>
      </div>
    </ModalShell>
  );
};
