import { useState, type ReactNode } from "react";
import { Loader, Menu, Text, UnstyledButton } from "@mantine/core";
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

// Your own menu, behind your picture: at the top right of the public header
// and the admin's phone header, and at the foot of the admin sidebar on a
// computer. It's kept apart from the site's menu on the left.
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
  const [signingOut, setSigningOut] = useState(false);
  const isSystemAdmin = useIsSystemAdmin();
  const isCompetitionAdmin = useIsCompetitionAdmin();
  const isAdmin = isSystemAdmin || isCompetitionAdmin;

  if (!me) return null;

  return (
    <Menu shadow="md" width={220} position={position} onOpen={onOpen}>
      <Menu.Target>
        <UnstyledButton
          // A target with your name already says what it is
          aria-label={target ? undefined : "Your account"}
          style={{ minWidth: 0 }}
        >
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
          leftSection={
            signingOut ? (
              <Loader size={16} color="red" />
            ) : (
              <IconLogout size={16} />
            )
          }
          disabled={signingOut}
          closeMenuOnClick={false}
          onClick={() => {
            setSigningOut(true);
            signOut()
              .then(() => routes.home().push())
              .catch((error: unknown) => {
                setSigningOut(false);
                onApiError(error);
              });
          }}
        >
          Sign out
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}
