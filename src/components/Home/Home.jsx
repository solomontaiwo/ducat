import { Suspense, useEffect } from "react";
import PropTypes from "prop-types";
import { useNavigate } from "../../router/RouterProvider";
import { useAuth } from "../../context/AuthProvider.jsx";
import { useUnifiedTransactions } from "../../context/UnifiedTransactionProvider.jsx";
import { isWeb } from "../../platform/index.js";
import lazyWithRetry from "../../utils/lazyWithRetry.js";
import LandingPage from "./LandingPage";
import LoadingWrapper from "../../utils/loadingWrapper";

const Onboarding = lazyWithRetry(() => import("../Onboarding/Onboarding"));

/**
 * Entry page for visitors. The apps (iOS, desktop) open on the interactive
 * onboarding; the website keeps its landing page and offers the onboarding at
 * /welcome (`onboarding`).
 */
const Home = ({ onboarding = false }) => {
  const navigate = useNavigate();
  const { currentUser, loading: authLoading } = useAuth();
  const { isDemo, loading: transactionsLoading } = useUnifiedTransactions();

  // Se autenticato o demo, reindirizza
  useEffect(() => {
    if (currentUser || isDemo) {
      navigate("/dashboard", { replace: true });
    }
  }, [currentUser, isDemo, navigate]);

  // Mostra solo il loader finché uno dei due loading è true OPPURE non è ancora chiaro se c'è utente o demo
  if (authLoading || transactionsLoading || typeof currentUser === "undefined" || typeof isDemo === "undefined") {
    return <LoadingWrapper loading={true}>{null}</LoadingWrapper>;
  }

  if (currentUser || isDemo) return null;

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
