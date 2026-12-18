import { useEffect } from "react";
import { useDisclosure } from "@mantine/hooks";
import { AppShell, Group, Burger, Container, Box } from "@mantine/core";
import { routes, routeGroups } from "../../routes";
import { useRoute } from "../../routes";
import { MeOrSignIn } from "./MeOrSignIn";
import { PhotoReminderStrip } from "./PhotoReminderStrip";
import { PhoneMenu } from "./PhoneMenu";
import { TopLogo } from "./TopLogo";
import { MenuItem } from "../components/MenuItem";
import Footer from "../footer/Footer";
import { useScrolledPast } from "../hooks/useScrolledPast";
import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";

interface MobileNavbarProps {
  children: React.ReactNode;
}

export function MainAppShell({ children }: MobileNavbarProps) {
  const [opened, { toggle, close }] = useDisclosure();
  const route = useRoute();

  // Close navbar when route changes
  useEffect(() => {
    close();
  }, [route, close]);

  const isHome = route.name === "home";
  // Only the homepage's header changes on scroll
  const isScrolled = useScrolledPast(30, isHome);
  const isTransparent = isHome && !isScrolled && !opened;
  const isMapPage = routeGroups.map.has(route);
  const isVoteScreen = routeGroups.voteScreen.has(route);
  // Not over the full-screen map and vote screens, and not on My entry, where
  // the photos are right there
  const showsPhotoReminder =
    !isMapPage && !isVoteScreen && route.name !== "myEntries";

  return (
    <AppShell header={{ height: 60 }} padding="md">
      <AppShell.Header
        style={{
          backgroundColor: isTransparent
            ? "transparent"
            : "var(--mantine-color-dark-8)",
          borderBottom: isTransparent
            ? "none"
            : "1px solid var(--mantine-color-dark-6)",
          boxShadow: undefined,
          transition: "opacity 150ms ease, background-color 150ms ease",
          pointerEvents: "auto",
          ["--menu-hover-bg" as string]: isTransparent
            ? "rgba(0, 0, 0, 0.28)"
            : "var(--mantine-color-dark-6)",
        }}
      >
        <Container size="lg" h="100%">
          <Group h="100%" px="md">
            <Burger
              opened={opened}
              onClick={toggle}
              hiddenFrom="sm"
              size="md"
              aria-label="Menu"
            />
            <Group justify="space-between" style={{ flex: 1 }}>
              <div
                style={{
                  opacity: isTransparent ? 0 : 1,
                  transition: "opacity 150ms ease",
                }}
                aria-hidden={isTransparent}
              >
                <TopLogo />
              </div>
              <Group gap={"xs"} visibleFrom="sm">
                <MenuItems />
                <MeOrSignIn />
              </Group>
              <Group gap={0} hiddenFrom="sm">
                {/* Your picture opens your own menu; the burger opens the
                    site's, PhoneMenu */}
                <MeOrSignIn onMenuOpen={close} />
              </Group>
            </Group>
          </Group>
        </Container>
      </AppShell.Header>

      <PhoneMenu opened={opened} onClose={close} />

      <AppShell.Main
        p={0}
        style={{
          // 100vh is taller than the screen while a phone's browser bars
          // show, which would let the one-screen vote pages scroll
          minHeight: isVoteScreen ? "100dvh" : "calc(100vh)",
          display: "flex",
          flexDirection: "column",
        }}
      >
        <Box
          style={{ flex: 1 }}
          mt={isHome || isMapPage ? 0 : 60}
          pb={isHome || isMapPage || isVoteScreen ? 0 : 60}
        >
          {showsPhotoReminder && (
            <PhotoReminderStrip underSeeThroughHeader={isHome} />
          )}
          {children}
        </Box>
        {!isMapPage && !isVoteScreen && <Footer />}
      </AppShell.Main>
    </AppShell>
  );
}

function MenuItems() {
  const competition = useQuery(api.public.competitions.current, {});
  return (
    <>
      <MenuItem link={routes.entries().link}>Entries</MenuItem>
      <MenuItem link={routes.map().link}>Map</MenuItem>
      <MenuItem link={routes.tickets().link}>Tickets</MenuItem>
      {competition?.votingOpen && (
        <MenuItem link={routes.voteLanding().link}>Vote</MenuItem>
      )}
    </>
  );
}
