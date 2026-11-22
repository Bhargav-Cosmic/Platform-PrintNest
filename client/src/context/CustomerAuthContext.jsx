import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';

const CustomerAuthContext = createContext(null);

export function CustomerAuthProvider({ children }) {
  const [customer, setCustomer] = useState(() => {
    try {
      const saved = localStorage.getItem('printonlineqr_customer');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const [token, setToken] = useState(() => {
    try {
      return localStorage.getItem('printonlineqr_customer_token') || null;
    } catch {
      return null;
    }
  });

  const [loading, setLoading] = useState(true);

  // Sync session on mount
  useEffect(() => {
    let active = true;
    if (token) {
      fetch('/api/customer/me', {
        headers: { Authorization: `Bearer ${token}` }
      })
        .then((res) => res.json())
        .then((data) => {
          if (!active) return;
          if (data.success && data.data) {
            setCustomer(data.data);
            localStorage.setItem('printonlineqr_customer', JSON.stringify(data.data));
          } else {
            // Token expired or invalid
            setCustomer(null);
            setToken(null);
            localStorage.removeItem('printonlineqr_customer');
            localStorage.removeItem('printonlineqr_customer_token');
          }
        })
        .catch(() => {
          // Network issue or offline - keep cached customer details
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    } else {
      setLoading(false);
    }
    return () => { active = false; };
  }, [token]);

  const login = useCallback(async (identifier, password) => {
    const res = await fetch('/api/auth/customer/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier, password })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.message || 'Login failed.');
    }
    const sessionToken = data.data.session_token;
    const customerData = data.data.customer;

    setToken(sessionToken);
    setCustomer(customerData);
    localStorage.setItem('printonlineqr_customer_token', sessionToken);
    localStorage.setItem('printonlineqr_customer', JSON.stringify(customerData));
    return customerData;
  }, []);

  const register = useCallback(async ({ name, phone, email, password, confirmPassword }) => {
    const res = await fetch('/api/auth/customer/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, phone, email, password, confirmPassword })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.message || 'Registration failed.');
    }
    const sessionToken = data.data.session_token;
    const customerData = data.data.customer;

    setToken(sessionToken);
    setCustomer(customerData);
    localStorage.setItem('printonlineqr_customer_token', sessionToken);
    localStorage.setItem('printonlineqr_customer', JSON.stringify(customerData));
    return customerData;
  }, []);

  const logout = useCallback(async () => {
    if (token) {
      try {
        await fetch('/api/auth/customer/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` }
        });
      } catch (_) {}
    }
    setToken(null);
    setCustomer(null);
    localStorage.removeItem('printonlineqr_customer');
    localStorage.removeItem('printonlineqr_customer_token');
  }, [token]);

  const updateProfile = useCallback(async ({ name, phone, email }) => {
    if (!token) throw new Error('You must be logged in.');
    const res = await fetch('/api/customer/profile', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ name, phone, email })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.message || 'Could not update profile.');
    }
    setCustomer(data.data);
    localStorage.setItem('printonlineqr_customer', JSON.stringify(data.data));
    return data.data;
  }, [token]);

  const changePassword = useCallback(async ({ currentPassword, newPassword, confirmPassword }) => {
    if (!token) throw new Error('You must be logged in.');
    const res = await fetch('/api/customer/password', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ currentPassword, newPassword, confirmPassword })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.message || 'Could not change password.');
    }
    return data;
  }, [token]);

  return (
    <CustomerAuthContext.Provider
      value={{
        customer,
        token,
        isAuthenticated: Boolean(customer && token),
        loading,
        login,
        register,
        logout,
        updateProfile,
        changePassword
      }}
    >
      {children}
    </CustomerAuthContext.Provider>
  );
}

export function useCustomerAuth() {
  const context = useContext(CustomerAuthContext);
  if (!context) {
    throw new Error('useCustomerAuth must be used within a CustomerAuthProvider');
  }
  return context;
}
