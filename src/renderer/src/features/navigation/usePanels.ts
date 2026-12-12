/** Which side panel is open (Saltanat, Pehchaan, Yaad-khana, Permissions, Models, History), their toggles, focus and Escape; the palette shortcut and the first-run check. */
import { useEffect } from 'react';
import type { AppCore } from '../../app/types.ts';

export function usePanels(app: AppCore) {
  const { modelsOpen, permissionsOpen, memoriesOpen, identityOpen, saltanatOpen, historyOpen } = app.state;
  const {
    setModelsOpen, setPermissionsOpen, setMemoriesOpen, setIdentityOpen, setSaltanatOpen, setWorkModeLabel,
    setHistoryOpen, setSessions, setHistoryLoading, setHistoryError, setHistoryNotice, setPaletteOpen,
    setOnboardingOpen,
  } = app.set;
  const {
    historyTrigger, historyHeading, modelsTrigger, modelsHeading, permissionsTrigger, memoriesTrigger,
    identityTrigger, permissionsHeading, saltanatTrigger,
  } = app.refs;

  useEffect(() => {
    window.vyomara.getOnboardingDone().then(done => setOnboardingOpen(!done)).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (saltanatOpen || modelsOpen) return;
    window.vyomara.getWorkMode().then(mode => setWorkModeLabel(mode.label)).catch(() => undefined);
  }, [saltanatOpen, modelsOpen]);

  // ⌘K / Ctrl+K opens the command palette from anywhere in the window.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen(open => !open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (historyOpen) historyHeading.current?.focus();
  }, [historyOpen]);

  useEffect(() => {
    if (modelsOpen) modelsHeading.current?.focus();
  }, [modelsOpen]);

  useEffect(() => {
    if (permissionsOpen) permissionsHeading.current?.focus();
  }, [permissionsOpen]);

  useEffect(() => {
    function handleEscape(event: KeyboardEvent): void {
      if (event.key !== 'Escape') return;
      if (historyOpen) {
        setHistoryOpen(false);
        historyTrigger.current?.focus();
      }
      if (modelsOpen) {
        setModelsOpen(false);
        modelsTrigger.current?.focus();
      }
      if (permissionsOpen) {
        setPermissionsOpen(false);
        permissionsTrigger.current?.focus();
      }
      if (memoriesOpen) {
        setMemoriesOpen(false);
        memoriesTrigger.current?.focus();
      }
      if (identityOpen) {
        setIdentityOpen(false);
        identityTrigger.current?.focus();
      }
      if (saltanatOpen) {
        setSaltanatOpen(false);
        saltanatTrigger.current?.focus();
      }
    }

    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [historyOpen, modelsOpen, permissionsOpen, memoriesOpen, identityOpen, saltanatOpen]);

  /** Activity is the panel shown when no other page is open: close them all. */
  function showActivity(): void {
    setHistoryOpen(false);
    setModelsOpen(false);
    setPermissionsOpen(false);
    setMemoriesOpen(false);
    setIdentityOpen(false);
    setSaltanatOpen(false);
  }

  function closePanel(): void {
    setHistoryOpen(false);
    historyTrigger.current?.focus();
  }

  async function toggleModels(): Promise<void> {
    if (modelsOpen) {
      setModelsOpen(false);
      return;
    }
    setHistoryOpen(false);
    setPermissionsOpen(false);
    setMemoriesOpen(false);
    setIdentityOpen(false);
    setSaltanatOpen(false);
    setModelsOpen(true);
  }

  function togglePermissions(): void {
    if (permissionsOpen) {
      setPermissionsOpen(false);
      return;
    }
    setHistoryOpen(false);
    setModelsOpen(false);
    setMemoriesOpen(false);
    setIdentityOpen(false);
    setSaltanatOpen(false);
    setPermissionsOpen(true);
  }

  function toggleMemories(): void {
    if (memoriesOpen) {
      setMemoriesOpen(false);
      return;
    }
    setHistoryOpen(false);
    setModelsOpen(false);
    setPermissionsOpen(false);
    setIdentityOpen(false);
    setSaltanatOpen(false);
    setMemoriesOpen(true);
  }

  function toggleIdentity(): void {
    if (identityOpen) {
      setIdentityOpen(false);
      return;
    }
    setHistoryOpen(false);
    setModelsOpen(false);
    setPermissionsOpen(false);
    setMemoriesOpen(false);
    setSaltanatOpen(false);
    setIdentityOpen(true);
  }

  function toggleSaltanat(): void {
    if (saltanatOpen) {
      setSaltanatOpen(false);
      return;
    }
    setHistoryOpen(false);
    setModelsOpen(false);
    setPermissionsOpen(false);
    setMemoriesOpen(false);
    setIdentityOpen(false);
    setSaltanatOpen(true);
  }

  async function toggleHistory(): Promise<void> {
    if (historyOpen) {
      setHistoryOpen(false);
      return;
    }

    setModelsOpen(false);
    setPermissionsOpen(false);
    setMemoriesOpen(false);
    setIdentityOpen(false);
    setSaltanatOpen(false);
    setHistoryOpen(true);
    setHistoryLoading(true);
    setHistoryError(undefined);
    setHistoryNotice(undefined);
    try {
      setSessions(await window.vyomara.listSessions());
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : 'Saved sessions could not be loaded.');
    } finally {
      setHistoryLoading(false);
    }
  }

  Object.assign(app.actions, { showActivity, closePanel, toggleModels, togglePermissions, toggleMemories, toggleIdentity, toggleSaltanat, toggleHistory });
}
