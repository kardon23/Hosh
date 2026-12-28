import React from 'react';
import {
  Menu,
  X,
  MessageSquare,
  Download,
  Layers,
  Settings,
  Plus,
  Trash2,
  Sun,
  Moon,
  Smartphone,
  Monitor,
  ChevronDown,
  Cpu,
  PlayCircle
} from 'lucide-react';
import { DownloadedModel, ChatSession } from '../types';

export type AppTab = 'runner' | 'catalog' | 'installed' | 'media' | 'settings';

interface AndroidTopBarProps {
  activeTab: AppTab;
  activeModel: DownloadedModel | null;
  isMobileFrame: boolean;
  mediaCount: number;
  onOpenDrawer: () => void;
  onOpenQuickModelPicker: () => void;
  onNavigateCatalog: () => void;
  onNavigateMedia: () => void;
  onNewChat: () => void;
}

export const AndroidTopBar: React.FC<AndroidTopBarProps> = ({
  activeTab,
  activeModel,
  isMobileFrame,
  mediaCount,
  onOpenDrawer,
  onOpenQuickModelPicker,
  onNavigateCatalog,
  onNavigateMedia,
  onNewChat,
}) => {
  const screenTitle =
    activeTab === 'catalog'
      ? 'دریافت و دانلود هوش'
      : activeTab === 'installed'
      ? 'مدیریت هوش‌های نصب‌شده'
      : activeTab === 'media'
      ? 'مدیا پلیر و گالری'
      : activeTab === 'settings'
      ? 'تنظیمات و مجوزهای گوشی'
      : null;

  return (
    <header className="h-14 px-3 md:px-4 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
      {/* Right (RTL): Hamburger Drawer Button */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          onClick={onOpenDrawer}
          aria-label="منوی اصلی"
          className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors ${
            isMobileFrame ? 'flex' : 'flex lg:hidden'
          }`}
        >
          <Menu className="w-5 h-5" />
        </button>

        {!isMobileFrame && (
          <span className="hidden lg:inline text-sm font-bold text-slate-900 dark:text-white whitespace-nowrap">
            {screenTitle || 'گفتگو و اجرای آفلاین'}
          </span>
        )}
      </div>

      {/* Center: Active Model Selector Trigger */}
      {activeTab === 'runner' ? (
        <button
          onClick={onOpenQuickModelPicker}
          className="min-h-[40px] max-w-[205px] sm:max-w-xs px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-white text-xs font-semibold flex items-center gap-2 transition-colors truncate"
        >
          <Cpu className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
          <span className="truncate">
            {activeModel ? activeModel.name : 'انتخاب هوش فعال...'}
          </span>
          <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
        </button>
      ) : (
        <span className="lg:hidden text-sm font-bold text-slate-900 dark:text-white truncate">
          {screenTitle}
        </span>
      )}

      {/* Left (RTL): Contextual Action */}
      <div className="flex items-center gap-1 shrink-0">
        {activeTab === 'runner' ? (
          <>
            <button
              onClick={onNavigateMedia}
              title="مدیا پلیر"
              className="min-h-[40px] px-2 py-1.5 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1 whitespace-nowrap relative"
            >
              <PlayCircle className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              {mediaCount > 0 && (
                <span className="text-[11px] font-mono tabular-nums">{mediaCount}</span>
              )}
            </button>
            <button
              onClick={onNewChat}
              title="گفتگوی جدید"
              className="min-h-[40px] px-2 py-1.5 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1 whitespace-nowrap"
            >
              <MessageSquare className="w-4 h-4" />
              <span className="hidden sm:inline">چت جدید</span>
            </button>
            <button
              onClick={onNavigateCatalog}
              className="min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 flex items-center gap-1 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>افزودن</span>
            </button>
          </>
        ) : (
          <button
            onClick={onNavigateCatalog}
            className="min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 flex items-center gap-1 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>دریافت هوش</span>
          </button>
        )}
      </div>
    </header>
  );
};

interface AndroidDrawerContentProps {
  activeTab: AppTab;
  setActiveTab: (tab: AppTab) => void;
  installedCount: number;
  mediaCount: number;
  sessions: ChatSession[];
  activeSessionId: string;
  onSelectSession: (id: string) => void;
  onNewChat: () => void;
  onDeleteSession: (id: string) => void;
  isDark: boolean;
  onToggleDark: () => void;
  isMobileFrame: boolean;
  onToggleMobileFrame: () => void;
  onCloseDrawer: () => void;
}

export const AndroidDrawerContent: React.FC<AndroidDrawerContentProps> = ({
  activeTab,
  setActiveTab,
  installedCount,
  mediaCount,
  sessions,
  activeSessionId,
  onSelectSession,
  onNewChat,
  onDeleteSession,
  isDark,
  onToggleDark,
  isMobileFrame,
  onToggleMobileFrame,
  onCloseDrawer,
}) => {
  const goTo = (tab: AppTab) => {
    setActiveTab(tab);
    onCloseDrawer();
  };

  return (
    <div className="flex flex-col h-full bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 select-none">
      {/* Drawer Brand Header */}
      <div className="px-4 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
            <Cpu className="w-5 h-5" />
          </div>
          <div>
            <span className="text-base font-bold block">هوش آفلاین</span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
              دستیار هوش مصنوعی گوشی
            </span>
          </div>
        </div>
        <button
          onClick={onCloseDrawer}
          className={`p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 ${
            isMobileFrame ? 'block' : 'block lg:hidden'
          }`}
          aria-label="بستن منو"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Primary Android Destinations */}
      <div className="p-3 space-y-1 border-b border-slate-100 dark:border-slate-800">
        <button
          onClick={() => goTo('runner')}
          className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center gap-3 transition-colors ${
            activeTab === 'runner'
              ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 font-semibold'
              : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <MessageSquare className="w-4 h-4 shrink-0" />
          <span>چت و اجرا</span>
        </button>

        <button
          onClick={() => goTo('catalog')}
          className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center gap-3 transition-colors ${
            activeTab === 'catalog'
              ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 font-semibold'
              : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Download className="w-4 h-4 shrink-0" />
          <span>دریافت و دانلود هوش</span>
        </button>

        <button
          onClick={() => goTo('installed')}
          className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center justify-between transition-colors ${
            activeTab === 'installed'
              ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 font-semibold'
              : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <span className="flex items-center gap-3">
            <Layers className="w-4 h-4 shrink-0" />
            <span>مدل‌های نصب‌شده</span>
          </span>
          <span className="text-xs font-mono text-slate-500 tabular-nums">{installedCount}</span>
        </button>

        <button
          onClick={() => goTo('media')}
          className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center justify-between transition-colors ${
            activeTab === 'media'
              ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 font-semibold'
              : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <span className="flex items-center gap-3">
            <PlayCircle className="w-4 h-4 shrink-0" />
            <span>مدیا پلیر و گالری</span>
          </span>
          <span className="text-xs font-mono text-slate-500 tabular-nums">{mediaCount}</span>
        </button>

        <button
          onClick={() => goTo('settings')}
          className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center gap-3 transition-colors ${
            activeTab === 'settings'
              ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 font-semibold'
              : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Settings className="w-4 h-4 shrink-0" />
          <span>تنظیمات و مجوزها</span>
        </button>
      </div>

      {/* Saved Chat Sessions List */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        <div className="flex items-center justify-between px-1">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            تاریخچه گفتگوها
          </span>
          <button
            onClick={() => {
              onNewChat();
              goTo('runner');
            }}
            className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>جدید</span>
          </button>
        </div>

        <div className="space-y-1">
          {sessions.map(s => {
            const selected = s.id === activeSessionId && activeTab === 'runner';
            return (
              <div
                key={s.id}
                className={`group flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs transition-colors ${
                  selected
                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                }`}
              >
                <button
                  onClick={() => {
                    onSelectSession(s.id);
                    goTo('runner');
                  }}
                  className="flex-1 text-right truncate py-1"
                >
                  {s.title}
                </button>
                {sessions.length > 1 && (
                  <button
                    onClick={() => onDeleteSession(s.id)}
                    className="p-1 text-slate-400 hover:text-rose-500 opacity-70 hover:opacity-100"
                    title="حذف گفتگو"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Bottom Theme & Android Frame Toggles */}
      <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
        <button
          onClick={onToggleDark}
          className="w-full min-h-[42px] px-3 py-2 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-between"
        >
          <span>{isDark ? 'تم تاریک فعال است' : 'تم روشن فعال است'}</span>
          {isDark ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
        </button>

        <button
          onClick={onToggleMobileFrame}
          className="w-full min-h-[42px] px-3 py-2 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-between"
        >
          <span>{isMobileFrame ? 'نمای گوشی اندروید' : 'نمای تمام‌صفحه'}</span>
          {isMobileFrame ? <Smartphone className="w-4 h-4" /> : <Monitor className="w-4 h-4" />}
        </button>
      </div>
    </div>
  );
};
