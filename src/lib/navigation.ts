import type { RoleSlug } from "@/types/database";

export interface NavItem {
  href: string;
  label: string;
  icon:
    | "LayoutDashboard"
    | "Lightbulb"
    | "FolderHeart"
    | "Bell"
    | "UserCircle"
    | "Users"
    | "Settings"
    | "Activity"
    | "Terminal";
}

export function getNavigationItems(role: RoleSlug): {
  primary: NavItem[];
  admin: NavItem[];
} {
  const primary: NavItem[] = [
    { href: "/dashboard", label: "ภาพรวมระบบ", icon: "LayoutDashboard" },
    { href: "/ideas", label: "ข้อเสนอทั้งหมด", icon: "Lightbulb" },
    { href: "/my-ideas", label: "ข้อเสนอของฉัน", icon: "FolderHeart" },
    { href: "/fivem-logs", label: "FiveM Logs", icon: "Terminal" },
    { href: "/notifications", label: "การแจ้งเตือน", icon: "Bell" },
    { href: "/profile", label: "โปรไฟล์", icon: "UserCircle" },
  ];

  const admin: NavItem[] =
    role === "super_admin"
      ? [
          { href: "/admin/users", label: "จัดการสมาชิก", icon: "Users" },
          { href: "/admin/settings", label: "ตั้งค่าระบบ", icon: "Settings" },
          {
            href: "/admin/activity-logs",
            label: "ประวัติกิจกรรม",
            icon: "Activity",
          },
        ]
      : [];

  return { primary, admin };
}
