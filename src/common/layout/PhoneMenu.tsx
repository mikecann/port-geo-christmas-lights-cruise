import { useState } from "react";
import {
  Avatar,
  Button,
  Divider,
  Drawer,
  Loader,
  NavLink,
  Stack,
} from "@mantine/core";
import { IconLogout } from "@tabler/icons-react";
import { Unauthenticated } from "convex/react";
import { useAuthActions } from "@convex-dev/auth/react";
import { useMe } from "../../auth/useMeHooks";
import { useErrorHandler } from "../errors";
import { routes } from "../../routes";
import { useSiteItems, type MenuItemData as Item } from "./useSiteItems";

// The site's menu on a phone, behind the burger: the site's pages, and Sign
// in when you're signed out. Your own pages are behind your picture instead
// (UserAvatarDropdown), on phones as on computers.
export function PhoneMenu({
  opened,
  onClose,
}: {
  opened: boolean;
  onClose: () => void;
}) {
  return (
    <Drawer
      opened={opened}
      onClose={onClose}
      size={300}
      padding="sm"
      withCloseButton={false}
      hiddenFrom="sm"
      // Below the 60px header, so its burger turns into the close button
      styles={{
        inner: { top: 60, height: "calc(100% - 60px)" },
        overlay: { top: 60 },
        content: { backgroundColor: "var(--mantine-color-dark-8)" },
        body: { height: "100%" },
      }}
    >
      <PhoneMenuItems />
    </Drawer>
  );
}

function PhoneMenuItems() {
  const site = useSiteItems();
  return (
    <Stack h="100%" gap={2}>
      {site.map((item) => (
        <MenuLink key={item.label} item={item} />
      ))}
      <Unauthenticated>
        <Divider my="sm" color="dark.5" />
        <Button
          component="a"
          variant="default"
          size="md"
          mx={4}
          {...routes.signin({
            returnTo: window.location.pathname + window.location.search,
          }).link}
        >
          Sign in
        </Button>
      </Unauthenticated>
    </Stack>
  );
}

export function MenuLink({ item }: { item: Item }) {
  return (
    <NavLink
      component="a"
      {...item.link}
      label={item.label}
      leftSection={<item.icon size={20} stroke={1.6} />}
      active={item.isActive}
      variant="light"
      color="gray"
      fz="md"
      py={10}
      style={{ borderRadius: "var(--mantine-radius-md)" }}
      aria-current={item.isActive ? "page" : undefined}
    />
  );
}

export function SignOutLink() {
  const { signOut } = useAuthActions();
  const onApiError = useErrorHandler();
  const [signingOut, setSigningOut] = useState(false);
  return (
    <NavLink
      component="button"
      label="Sign out"
      leftSection={<IconLogout size={20} stroke={1.6} />}
      rightSection={signingOut ? <Loader size="xs" color="red" /> : null}
      disabled={signingOut}
      c="red.5"
      fz="md"
      py={10}
      style={{ borderRadius: "var(--mantine-radius-md)" }}
      onClick={() => {
        setSigningOut(true);
        signOut()
          .then(() => routes.home().push())
          .catch((error: unknown) => {
            setSigningOut(false);
            onApiError(error);
          });
      }}
    />
  );
}

// Your picture, or your initial when there isn't one
export function MeAvatar({ size }: { size?: string }) {
  const me = useMe();
  if (!me) return null;
  return (
    <Avatar src={me.image} alt={me.name || "You"} radius="xl" size={size}>
      {(me.name || me.email || "?")[0]?.toUpperCase()}
    </Avatar>
  );
}
