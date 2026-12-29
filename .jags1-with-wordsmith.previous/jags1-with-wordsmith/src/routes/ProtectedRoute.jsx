import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext.jsx";
import { AuthPageSkeleton } from "../components/common/LoadingSkeletons.jsx";

export default function ProtectedRoute({ children, role }) {
  const { loading, isAuthenticated, profile, mustChangePassword } = useAuth();
  const location = useLocation();

  if (loading) {
    return <AuthPageSkeleton />;
  }
  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }
  if (mustChangePassword && location.pathname !== "/login") {
    return <Navigate to="/login" replace />;
  }
  if (profile.status !== "active") {
    return <Navigate to="/login" replace />;
  }
  if (role && profile.role !== role) {
    const target = profile.role === "admin" ? "/admin/dashboard" : "/player/dashboard";
    return <Navigate to={target} replace />;
  }
  return children;
}
