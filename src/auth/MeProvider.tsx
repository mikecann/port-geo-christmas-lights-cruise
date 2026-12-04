import { useEffect, type ReactNode } from "react";
import { useConvexAuth, useQuery } from "convex/react";
import { useAuthActions } from "@convex-dev/auth/react";
import { api } from "../../convex/_generated/api";
import { MeContext } from "./MeContext";
import { useForgetSentCodeOnSignInOrOut } from "./sentCode";

interface MeProviderProps {
  children: ReactNode;
}

export function MeProvider({ children }: MeProviderProps) {
  const me = useQuery(api.public.user.find);
  const isLoading = me === undefined;
  useForgetSentCodeOnSignInOrOut();
  useSignOutIfAccountIsGone();

  return (
    <MeContext.Provider value={{ me, isLoading }}>
      {children}
    </MeContext.Provider>
  );
}

// Otherwise a browser whose account was deleted looks signed in to every page
// but has nobody to act as, so entering or voting fails with "Please sign in"
function useSignOutIfAccountIsGone() {
  const { isAuthenticated } = useConvexAuth();
  const { signOut } = useAuthActions();
  const isGone = useQuery(
    api.public.user.isAccountGone,
    isAuthenticated ? {} : "skip",
  );
  useEffect(() => {
    // signOut swallows its own errors
    if (isGone) void signOut();
  }, [isGone, signOut]);
}
