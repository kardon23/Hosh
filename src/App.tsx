/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, lazy, Suspense } from 'react';
import { AndroidTopBar, AndroidDrawerContent, AppTab } from './components/Navbar';
import { ChatInterface } from './components/ChatInterface';
import type { MediaStudioSubTab } from './components/MediaPlayerModal';

const ModelManager = lazy(() =>
  import('./components/ModelManager').then(m => ({ default: m.ModelManager }))
);
const SettingsScreen = lazy(() =>
  import('./components/SettingsScreen').then(m => ({ default: m.SettingsScreen }))
);
const MediaLibraryScreen = lazy(() =>
  import('./components/MediaPlayerModal').then(m => ({ default: m.MediaLibraryScreen }))
);
const StartupPermissionsModal = lazy(() =>
  import('./components/StartupPermissionsModal').then(m => ({ default: m.StartupPermissionsModal }))
);
import {
  DownloadedModel,
  ChatSession,
  ChatMessage,
  GeneratedImageItem,
  GeneratedVideoItem,
  AudioStudioItem,
  EngineModalityId
} from './types';
import {
  loadPersistedModels,
  savePersistedModels,
  loadChatSessions,
  saveChatSessions,
  syncNativeModelsWithStorage
} from './services/modelStorage';
import {
  isFolderProvisioned,
  provisionDedicatedStorageFolder
} from './services/deviceProvisioning';
import {
  loadAllPersistedMedia,
  removePersistedMediaRecord,
  upsertPersistedMediaRecord
} from './services/mediaPersistence';
import { isAndroidNativeEngineAvailable } from './services/nativeLlamaBridge';
import { engine } from './services/inferenceEngine';

export default function App() {
  // Home page is Offline Chat & Execution (Android Drawer + TopBar layout)
  const [activeTab, setActiveTab] = useState<AppTab>('runner');
  const [isMobileFrame, setIsMobileFrame] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    const isCapacitorNative = Boolean((window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.());
    if (isCapacitorNative || window.innerWidth < 640) return false;
    return true;
  });
  const [isDrawerOpen, setIsDrawerOpen] = useState<boolean>(false);
  const [showQuickModelPicker, setShowQuickModelPicker] = useState<boolean>(false);
  // Google Play best practice: request runtime permissions only just-in-time when needed, not eagerly at launch
  const [showStartupPermissions, setShowStartupPermissions] = useState<boolean>(false);
  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem('hoosh_offline_theme') === 'dark';
  });

  const [downloadedModels, setDownloadedModels] = useState<DownloadedModel[]>(() =>
    loadPersistedModels()
  );

  const [activeModel, setActiveModel] = useState<DownloadedModel | null>(() => {
    const initial = loadPersistedModels();
    const found = initial.find(m => m.isActive && m.status === 'ready') || null;
    engine.syncInitialModel(found);
    return found;
  });

  const [sessions, setSessions] = useState<ChatSession[]>(() => loadChatSessions());
  const [activeSessionId, setActiveSessionId] = useState<string>(() => loadChatSessions()[0].id);
  const [isFolderReady, setIsFolderReady] = useState<boolean>(() => isFolderProvisioned());

  // Shared media outputs accessible in both studios and Media Player & Gallery
  const [generatedImages, setGeneratedImages] = useState<GeneratedImageItem[]>([]);
  const [generatedVideos, setGeneratedVideos] = useState<GeneratedVideoItem[]>([]);
  const [audioHistory, setAudioHistory] = useState<AudioStudioItem[]>([]);
  const [modelManagerInitialSection, setModelManagerInitialSection] = useState<'catalog' | 'installed' | 'engines'>('catalog');
  const [mediaInitialSubTab, setMediaInitialSubTab] = useState<MediaStudioSubTab>('library');

  const totalMediaCount =
    generatedImages.length + generatedVideos.length + audioHistory.length;

  // Hydrate persistent media library across app restarts
  useEffect(() => {
    let cancelled = false;
    loadAllPersistedMedia()
      .then(({ images, videos, audios }) => {
        if (cancelled) return;
        if (images.length > 0) setGeneratedImages(images);
        if (videos.length > 0) setGeneratedVideos(videos);
        if (audios.length > 0) setAudioHistory(audios);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
      localStorage.setItem('hoosh_offline_theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('hoosh_offline_theme', 'light');
    }
  }, [isDark]);

  // Keep manifest updated when folder permission has already been granted
  useEffect(() => {
    if (!isFolderReady) return;
    provisionDedicatedStorageFolder(downloadedModels, false).catch(() => {});
  }, [downloadedModels, isFolderReady]);

  useEffect(() => {
    savePersistedModels(downloadedModels);
  }, [downloadedModels]);

  useEffect(() => {
    saveChatSessions(sessions);
  }, [sessions]);

  // Reconcile installed models list against real Android internal storage on launch
  useEffect(() => {
    if (!isAndroidNativeEngineAvailable()) return;
    let cancelled = false;
    syncNativeModelsWithStorage(downloadedModels)
      .then(synced => {
        if (!cancelled) {
          setDownloadedModels(synced.map(m => ({ ...m, isActive: false, isLoaded: false })));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const activeSession =
    sessions.find(s => s.id === activeSessionId) || sessions[0];

  const handleUpdateSessionMessages = (sessionId: string, newMessages: ChatMessage[]) => {
    setSessions(prev =>
      prev.map(s => {
        if (s.id !== sessionId) return s;
        const firstUser = newMessages.find(m => m.role === 'user');
        const autoTitle = firstUser
          ? firstUser.content.slice(0, 28) + (firstUser.content.length > 28 ? '...' : '')
          : 'گفتگوی جدید';
        return {
          ...s,
          title: autoTitle,
          updatedAt: Date.now(),
          messages: newMessages,
        };
      })
    );
  };

  const handleNewChat = () => {
    const newSession: ChatSession = {
      id: `session-${Date.now()}`,
      title: 'گفتگوی جدید',
      updatedAt: Date.now(),
      messages: [],
    };
    setSessions(prev => [newSession, ...prev]);
    setActiveSessionId(newSession.id);
    setActiveTab('runner');
  };

  const handleDeleteSession = (id: string) => {
    setSessions(prev => {
      const remaining = prev.filter(s => s.id !== id);
      if (id === activeSessionId && remaining.length > 0) {
        setActiveSessionId(remaining[0].id);
      }
      return remaining;
    });
  };

  const handleSelectAndLoadModel = async (model: DownloadedModel) => {
    await engine.loadModel(model);
    setDownloadedModels(prev =>
      prev.map(m => ({
        ...m,
        isActive: m.id === model.id,
        isLoaded: m.id === model.id,
      }))
    );
    setActiveModel({
      ...model,
      isActive: true,
      isLoaded: true,
    });
  };

  const handleUnloadModel = async () => {
    await engine.unloadModel();
    setDownloadedModels(prev => prev.map(m => ({ ...m, isActive: false, isLoaded: false })));
    setActiveModel(null);
  };

  const handleDeleteAudio = (id: string) => {
    removePersistedMediaRecord(id).catch(() => {});
    setAudioHistory(prev => {
      const target = prev.find(a => a.id === id);
      if (target?.audioUrl?.startsWith('blob:')) {
        URL.revokeObjectURL(target.audioUrl);
      }
      return prev.filter(a => a.id !== id);
    });
  };

  const handleDeleteVideo = (id: string) => {
    removePersistedMediaRecord(id).catch(() => {});
    setGeneratedVideos(prev => {
      const target = prev.find(v => v.id === id);
      if (target?.videoUrl?.startsWith('blob:')) {
        URL.revokeObjectURL(target.videoUrl);
      }
      return prev.filter(v => v.id !== id);
    });
  };

  const handleDeleteImage = (id: string) => {
    removePersistedMediaRecord(id).catch(() => {});
    setGeneratedImages(prev => {
      const target = prev.find(img => img.id === id);
      const url = target?.imageUrl || target?.dataUrl;
      if (url?.startsWith('blob:')) {
        URL.revokeObjectURL(url);
      }
      return prev.filter(img => img.id !== id);
    });
  };

  const handleUpdateAudioTranscript = (id: string, nextText: string) => {
    setAudioHistory(prev =>
      prev.map(a => {
        if (a.id !== id) return a;
        const updated = { ...a, text: nextText };
        upsertPersistedMediaRecord('audio', updated).catch(() => {});
        return updated;
      })
    );
  };

  const navigateToEngines = () => {
    setModelManagerInitialSection('engines');
    setActiveTab('catalog');
  };

  const navigateToStudioForEngine = (engineId: EngineModalityId) => {
    if (engineId === 'ocr_vision' || engineId === 'llm_text') {
      setActiveTab('runner');
      return;
    }
    if (engineId === 'image_diffusion') setMediaInitialSubTab('image_studio');
    else if (engineId === 'video_diffusion') setMediaInitialSubTab('video_studio');
    else if (engineId === 'music_audio') setMediaInitialSubTab('music_studio');
    else setMediaInitialSubTab('speech_studio');
    setActiveTab('media');
  };

  const drawerProps = {
    activeTab,
    setActiveTab,
    installedCount: downloadedModels.length,
    mediaCount: totalMediaCount,
    sessions,
    activeSessionId: activeSession.id,
    onSelectSession: setActiveSessionId,
    onNewChat: handleNewChat,
    onDeleteSession: handleDeleteSession,
    isDark,
    onToggleDark: () => setIsDark(d => !d),
    isMobileFrame,
    onToggleMobileFrame: () => setIsMobileFrame(f => !f),
    onCloseDrawer: () => setIsDrawerOpen(false),
  };

  const appBody = (
    <div className="flex-1 flex overflow-hidden relative bg-slate-50 dark:bg-slate-950">
      {/* Persistent Drawer on Desktop Fullscreen Mode */}
      {!isMobileFrame && (
        <aside className="hidden lg:block w-72 border-l border-slate-200 dark:border-slate-800 shrink-0">
          <AndroidDrawerContent {...drawerProps} />
        </aside>
      )}

      {/* Sliding Android Drawer Overlay (Mobile Frame or Mobile Viewport) */}
      {isDrawerOpen && (
        <div
          className="absolute inset-0 z-50 bg-black/45 backdrop-blur-xs flex justify-start"
          onClick={() => setIsDrawerOpen(false)}
        >
          <div
            className="w-72 max-w-[82%] h-full shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <AndroidDrawerContent {...drawerProps} />
          </div>
        </div>
      )}

      {/* Active Screen Content */}
      <div className="flex-1 flex flex-col overflow-hidden">
        <AndroidTopBar
          activeTab={activeTab}
          activeModel={activeModel}
          isMobileFrame={isMobileFrame}
          mediaCount={totalMediaCount}
          onOpenDrawer={() => setIsDrawerOpen(true)}
          onOpenQuickModelPicker={() => setShowQuickModelPicker(true)}
          onNavigateCatalog={() => setActiveTab('catalog')}
          onNavigateMedia={() => setActiveTab('media')}
          onNewChat={handleNewChat}
        />

        <main className="flex-1 flex flex-col overflow-hidden">
          {activeTab === 'runner' && (
            <ChatInterface
              downloadedModels={downloadedModels}
              activeModel={activeModel}
              activeSession={activeSession}
              onUpdateSessionMessages={handleUpdateSessionMessages}
              showQuickModelPicker={showQuickModelPicker}
              onCloseQuickModelPicker={() => setShowQuickModelPicker(false)}
              onOpenQuickModelPicker={() => setShowQuickModelPicker(true)}
              onSelectAndLoadModel={handleSelectAndLoadModel}
              onUnloadModel={handleUnloadModel}
              onNavigateToInstalled={() => {
                setModelManagerInitialSection('installed');
                setActiveTab('installed');
              }}
              onNavigateToCatalog={() => {
                setModelManagerInitialSection('catalog');
                setActiveTab('catalog');
              }}
              onNavigateToEngines={navigateToEngines}
              onNavigateToMedia={() => {
                setMediaInitialSubTab('library');
                setActiveTab('media');
              }}
              onAddAudio={item => setAudioHistory(prev => [item, ...prev])}
              onAddVideo={item => setGeneratedVideos(prev => [item, ...prev])}
            />
          )}

          {(activeTab === 'catalog' || activeTab === 'installed') && (
            <Suspense
              fallback={
                <div className="flex-1 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
                  در حال بارگذاری مدیریت مدل‌ها...
                </div>
              }
            >
              <ModelManager
                initialSection={activeTab === 'installed' ? 'installed' : modelManagerInitialSection}
                downloadedModels={downloadedModels}
                setDownloadedModels={setDownloadedModels}
                activeModel={activeModel}
                setActiveModel={setActiveModel}
                onLaunchRunner={() => setActiveTab('runner')}
                onOpenEngineStudio={navigateToStudioForEngine}
              />
            </Suspense>
          )}

          {activeTab === 'media' && (
            <Suspense
              fallback={
                <div className="flex-1 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
                  در حال بارگذاری استودیو و کتابخانه رسانه...
                </div>
              }
            >
              <MediaLibraryScreen
                initialSubTab={mediaInitialSubTab}
                audioItems={audioHistory}
                videoItems={generatedVideos}
                imageItems={generatedImages}
                onDeleteAudio={handleDeleteAudio}
                onDeleteVideo={handleDeleteVideo}
                onDeleteImage={handleDeleteImage}
                onUpdateAudioTranscript={handleUpdateAudioTranscript}
                onAddAudio={item => setAudioHistory(prev => [item, ...prev])}
                onAddVideo={item => setGeneratedVideos(prev => [item, ...prev])}
                onAddImage={item => setGeneratedImages(prev => [item, ...prev])}
                onNavigateToEngines={navigateToEngines}
              />
            </Suspense>
          )}

          {activeTab === 'settings' && (
            <Suspense
              fallback={
                <div className="flex-1 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
                  در حال بارگذاری تنظیمات...
                </div>
              }
            >
              <SettingsScreen
                downloadedModels={downloadedModels}
                isFolderReady={isFolderReady}
                onFolderProvisioned={() => setIsFolderReady(true)}
                isDark={isDark}
                onToggleDark={() => setIsDark(d => !d)}
                onOpenPermissionsPrompt={() => setShowStartupPermissions(true)}
              />
            </Suspense>
          )}
        </main>
      </div>

      {/* Immediate Device Permissions Onboarding Modal */}
      {showStartupPermissions && (
        <Suspense fallback={null}>
          <StartupPermissionsModal
            isOpen={showStartupPermissions}
            downloadedModels={downloadedModels}
            onClose={() => setShowStartupPermissions(false)}
            onPermissionsUpdated={() => {
              if (isFolderProvisioned()) setIsFolderReady(true);
            }}
          />
        </Suspense>
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-0 md:p-5 transition-colors">
      {isMobileFrame ? (
        <div className="w-full max-w-[420px] h-[94vh] max-h-[900px] bg-slate-900 rounded-[44px] shadow-2xl border-4 border-slate-800 flex flex-col overflow-hidden relative ring-1 ring-white/10">
          {/* Android Camera Punch-Hole Top Bar */}
          <div className="h-6 bg-slate-950 flex items-center justify-center shrink-0">
            <div className="w-3 h-3 rounded-full bg-slate-800 border border-slate-700" />
          </div>

          <div className="flex-1 flex flex-col overflow-hidden relative">
            {appBody}
          </div>

          {/* Android Gesture Navigation Bar */}
          <div className="h-4 bg-slate-950 flex items-center justify-center shrink-0">
            <div className="w-28 h-1 bg-slate-700 rounded-full" />
          </div>
        </div>
      ) : (
        <div className="w-full h-screen md:h-[94vh] md:max-w-7xl bg-white dark:bg-slate-900 md:rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden">
          {appBody}
        </div>
      )}
    </div>
  );
}
