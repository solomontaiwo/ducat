import { Suspense, useEffect } from "react";
import PropTypes from "prop-types";
import { useNavigate } from "../../router/RouterProvider";
import { useAuth } from "../../context/AuthProvider.jsx";
import { useTransactionActions } from "../../context/UnifiedTransactionProvider.jsx";
import { isWeb } from "../../platform/index.js";
import lazyWithRetry from "../../utils/lazyWithRetry.js";
import { loadOnboarding } from "../../router/routeLoaders.js";
import LandingPage from "./LandingPage";
import LoadingWrapper from "../../utils/loadingWrapper";

const Onboarding = lazyWithRetry(loadOnboarding);

/**
 * Entry page for visitors. The apps (iOS, desktop) open on the interactive
 * onboarding; the website keeps its landing page and offers the onboarding at
 * /welcome (`onboarding`).
 */
const Home = ({ onboarding = false }) => {
  const navigate = useNavigate();
  const { currentUser, loading: authLoading } = useAuth();
  const { isLocal, loading: transactionsLoading } = useTransactionActions();

  // Signed in, or using the app without an account: straight into the app.
  useEffect(() => {
    if (currentUser || isLocal) {
      navigate("/dashboard", { replace: true });
    }
  }, [currentUser, isLocal, navigate]);

  if (authLoading || transactionsLoading || typeof currentUser === "undefined") {
    return <LoadingWrapper loading={true}>{null}</LoadingWrapper>;
  }

  if (currentUser || isLocal) return null;

  if (onboarding || !isWeb()) {
    return (
      <Suspense fallback={<LoadingWrapper loading={true}>{null}</LoadingWrapper>}>
        <Onboarding />
      </Suspense>
    );
  }
  return <LandingPage />;
};

Home.propTypes = {
  onboarding: PropTypes.bool,
};

export default Home;
