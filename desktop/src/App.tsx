import React, { useCallback, useEffect, useState } from "react";
import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauriRuntime } from "@/lib/tauri";
import { AppProvider, useApp } from "@/context/app-context";
import { ToastProvider, Skeleton } from "@/components/ui";
import { AppShell } from "@/components/shell";
import { Titlebar } from "@/components/titlebar";
import { UpdateChecker } from "@/components/update-checker";
import { LoginPage } from "@/pages/login-page";
import { DashboardPage } from "@/pages/dashboard-page";
import { LeaderboardPage } from "@/pages/leaderboard-page";
import { FiveMLogsPage } from "@/pages/fivem-logs-page";
import { IdeasPage } from "@/pages/ideas-page";
import { CreateIdeaPage } from "@/pages/create-idea-page";
import { IdeaDetailPage } from "@/pages/idea-detail-page";
import { NotificationsPage } from "@/pages/notifications-page";
import { ProfilePage } from "@/pages/profile-page";
import {
  AdminActivityLogsPage,
  AdminSettingsPage,
  AdminUsersPage,
} from "@/pages/admin-pages";

function AppRoutes() {
  const { user, loading } = useApp();

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#F5F5F7]">
        <div className="flex flex-col items-center gap-3">
          <img
            src="/logo.png"
            alt="Sun City"
            className="h-16 w-16 object-contain drop-shadow-md"
          />
          <Skeleton className="h-3 w-32" />
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="/login" element={<Navigate to="/dashboard" replace />} />
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/leaderboard" element={<LeaderboardPage />} />
        <Route path="/fivem-logs" element={<FiveMLogsPage />} />
        <Route path="/ideas" element={<IdeasPage defaultScope="all" />} />
        <Route path="/ideas/create" element={<CreateIdeaPage />} />
        <Route path="/ideas/:id" element={<IdeaDetailPage />} />
        <Route path="/my-ideas" element={<IdeasPage defaultScope="mine" />} />
        <Route path="/notifications" element={<NotificationsPage />} />
        <Route path="/profile" element={<ProfilePage />} />
        {user.role === "super_admin" && (
          <>
            <Route path="/admin/users" element={<AdminUsersPage />} />
            <Route path="/admin/settings" element={<AdminSettingsPage />} />
            <Route
              path="/admin/activity-logs"
              element={<AdminActivityLogsPage />}
            />
          </>
        )}
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </AppShell>
  );
}

export function App() {
  const [isFullscreen, setIsFullscreen] = useState(false);

  const toggleFullscreen = useCallback(async () => {
    if (!isTauriRuntime()) {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen().catch(() => {});
        setIsFullscreen(true);
      } else {
        await document.exitFullscreen().catch(() => {});
        setIsFullscreen(false);
      }
      return;
    }
    try {
      const win = getCurrentWindow();
      const next = !(await win.isFullscreen());
      await win.setFullscreen(next);
      setIsFullscreen(next);
    } catch {
      // Ignore
    }
  }, []);

  useEffect(() => {
    if (!isTauriRuntime()) {
      const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
      document.addEventListener("fullscreenchange", onFsChange);
      return () => document.removeEventListener("fullscreenchange", onFsChange);
    }

    const win = getCurrentWindow();
    void win.isFullscreen().then(setIsFullscreen).catch(() => {});
    const unlistenPromise = win.onResized(async () => {
      try {
        setIsFullscreen(await win.isFullscreen());
      } catch {
        // Ignore
      }
    });
    return () => {
      void unlistenPromise.then((fn) => fn());
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F11") {
        e.preventDefault();
        void toggleFullscreen();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleFullscreen]);

  return (
    <ToastProvider>
      <AppProvider>
        <UpdateChecker />
        <div
          className={
            isFullscreen
              ? "flex h-screen w-screen flex-col overflow-hidden bg-black p-[8px] transition-[padding,background-color] duration-200"
              : "flex h-screen flex-col overflow-hidden bg-[#F8F8FA]"
          }
        >
          <div
            className={
              isFullscreen
                ? "flex min-h-0 flex-1 flex-col overflow-hidden rounded-[16px] bg-[#F8F8FA] shadow-[0_0_0_1px_rgba(255,255,255,0.08)]"
                : "flex min-h-0 flex-1 flex-col overflow-hidden"
            }
          >
            <Titlebar
              isFullscreen={isFullscreen}
              onToggleFullscreen={toggleFullscreen}
            />
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <HashRouter>
                <AppRoutes />
              </HashRouter>
            </div>
          </div>
        </div>
      </AppProvider>
    </ToastProvider>
  );
}
