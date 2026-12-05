import { routeGroups, useRoute } from "../../routes";
import { MainAppShell } from "./MainAppShell";

interface LayoutProps {
  children: React.ReactNode;
}

export function Layout({ children }: LayoutProps) {
  const route = useRoute();
  // The admin has its own frame, AccountShell, with a sidebar instead of the
  // public header and footer. Your own pages sit in the public one, behind
  // your picture.
  if (routeGroups.admin.has(route)) return <>{children}</>;
  return <MainAppShell>{children}</MainAppShell>;
}
