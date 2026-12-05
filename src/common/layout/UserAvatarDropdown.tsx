import type { ReactNode } from "react";
import { Menu, Text, UnstyledButton } from "@mantine/core";
import type { FloatingPosition } from "@mantine/core";
import {
  IconChristmasTree,
  IconHeart,
  IconLayoutDashboard,
  IconLogout,
  IconUserCircle,
} from "@tabler/icons-react";
import { MeAvatar } from "./PhoneMenu";
import { useAuthActions } from "@convex-dev/auth/react";
import {
  useMe,
  useIsCompetitionAdmin,
  useIsSystemAdmin,
} from "../../auth/useMeHooks";
import { useErrorHandler } from "../errors";
import { routes } from "../../routes";

// Your own menu, behind your picture at the top right on every screen size.
// It's kept apart from the site's menu on the left.
export function UserAvatarDropdown({
  target,
  position = "bottom-end",
  onOpen,
}: {
  // What to click, when it's more than your picture
  target?: ReactNode;
  position?: FloatingPosition;
  onOpen?: () => void;
}) {
  const me = useMe();
  const { signOut } = useAuthActions();
  const onApiError = useErrorHandler();
  const isSystemAdmin = useIsSystemAdmin();
  const isCompetitionAdmin = useIsCompetitionAdmin();
  const isAdmin = isSystemAdmin || isCompetitionAdmin;

  if (!me) return null;

  return (
    <Menu shadow="md" width={220} position={position} onOpen={onOpen}>
      <Menu.Target>
        <UnstyledButton aria-label="Your account" style={{ minWidth: 0 }}>
          {target ?? <MeAvatar />}
        </UnstyledButton>
      </Menu.Target>

      <Menu.Dropdown>
        <Menu.Label>Signed in as</Menu.Label>
        <Text size="sm" fw={500} px="sm" truncate>
          {me.name || "No name"}
        </Text>
        {me.email && (
          <Text size="xs" c="dimmed" px="sm" pb={6} truncate>
            {me.email}
          </Text>
        )}
        <Menu.Divider />
        <Menu.Item
          component="a"
          leftSection={<IconChristmasTree size={16} />}
          {...routes.myEntries().link}
        >
          My entry
        </Menu.Item>
        <Menu.Item
          component="a"
          leftSection={<IconHeart size={16} />}
          {...routes.myVotes().link}
        >
          My votes
        </Menu.Item>
        <Menu.Item
          component="a"
          leftSection={<IconUserCircle size={16} />}
          {...routes.settings().link}
        >
          Account
        </Menu.Item>
        {isAdmin && (
          <Menu.Item
            component="a"
            leftSection={<IconLayoutDashboard size={16} />}
            {...routes.admin().link}
          >
            Admin
          </Menu.Item>
        )}
        <Menu.Divider />
        <Menu.Item
          color="red"
          leftSection={<IconLogout size={16} />}
          onClick={() =>
            signOut()
              .then(() => routes.home().push())
              .catch(onApiError)
          }
        >
          Sign out
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}
