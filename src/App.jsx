import React from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import Layout from './components/Layout';
import Login from './components/Login';
import Signup from './components/Signup';
import LandingPage from './components/LandingPage';
import Settings from './components/Settings';
import Dashboard from './components/Dashboard';
import FoodLog from './components/FoodLog';
import Assistant from './components/Assistant';
import MealPlan from './components/MealPlan';
import Progress from './components/Progress';
import ErrorBoundary from './components/ErrorBoundary';

function RootRoute() {
  const { currentUser } = useAuth();
  const location = useLocation();

  if (!currentUser) {
    if (location.pathname === '/') {
      return <LandingPage />;
    }
    return <Navigate to="/login" replace />;
  }

  return <Layout />;
}

function App() {
  return (
    <ErrorBoundary>
      <Router>
        <AuthProvider>
          <Routes>
            <Route path="/landing" element={<LandingPage />} />
            <Route path="/login" element={<Login />} />
            <Route path="/signup" element={<Signup />} />

            <Route path="/" element={<RootRoute />}>
              <Route index element={<Dashboard />} />
              <Route path="log" element={<FoodLog />} />
              <Route path="assistant" element={<Assistant />} />
              <Route path="mealplan" element={<MealPlan />} />
              <Route path="progress" element={<Progress />} />
              <Route path="settings" element={<Settings />} />
            </Route>
          </Routes>
        </AuthProvider>
      </Router>
    </ErrorBoundary>
  );
}

export default App;
