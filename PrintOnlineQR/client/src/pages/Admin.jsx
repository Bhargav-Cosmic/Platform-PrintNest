import { useEffect, useState } from "react";

const API_URL = "http://localhost:5000";
const SHOP_ID = "SHOP001";
import "./Admin.css";

function Admin() {
  const [token, setToken] = useState(
    () => sessionStorage.getItem("printqr_admin_token") || ""
  );

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const [activeTab, setActiveTab] = useState("dashboard");

  const [dashboard, setDashboard] = useState(null);
  const [orders, setOrders] = useState([]);
  const [queue, setQueue] = useState([]);
  const [shop, setShop] = useState(null);
  const [report, setReport] = useState(null);

  const [savingPricing, setSavingPricing] = useState(false);
  const [savingShop, setSavingShop] = useState(false);

  // --------------------------------------------------
  // AUTH HEADERS
  // --------------------------------------------------

  const authHeaders = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };

  // --------------------------------------------------
  // LOAD DASHBOARD
  // --------------------------------------------------

 const loadDashboard = async () => {
  try {
    const response = await fetch(
      `${API_URL}/api/admin/dashboard`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
      }
    );

    const text = await response.text();

    if (!text.trim()) {
      throw new Error(
        `Dashboard returned an empty response. HTTP ${response.status}`
      );
    }

    if (text.trim().startsWith("<")) {
      throw new Error(
        `Backend returned HTML instead of JSON. HTTP ${response.status}`
      );
    }

    let data;

    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(
        `Dashboard returned invalid JSON: ${text}`
      );
    }

    if (!response.ok || !data.success) {
      throw new Error(
        data.message ||
          `Dashboard API failed. HTTP ${response.status}`
      );
    }

    setDashboard(data.summary);

  } catch (err) {
    console.error("DASHBOARD ERROR:", err);
    throw err;
  }
};
  // --------------------------------------------------
  // LOAD ORDERS
  // --------------------------------------------------

  const loadOrders = async () => {
    const response = await fetch(
      `${API_URL}/api/admin/orders`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }
    );

    const text = await response.text();
    if (text.trim().startsWith("<")) return;
    const data = JSON.parse(text);

    if (!response.ok || !data.success) {
      throw new Error(
        data.message || "Unable to load orders."
      );
    }

    setOrders(data.orders || []);
  };

  // --------------------------------------------------
  // LOAD QUEUE
  // --------------------------------------------------

  const loadQueue = async () => {
    const response = await fetch(
      `${API_URL}/api/dev/queue`
    );

    const text = await response.text();
    if (text.trim().startsWith("<")) return;
    const data = JSON.parse(text);

    if (response.ok && data.success) {
      setQueue(data.queue || []);
    }
  };

  // --------------------------------------------------
  // LOAD SHOP
  // --------------------------------------------------

  const loadShop = async () => {
    const response = await fetch(
      `${API_URL}/api/admin/shop/${SHOP_ID}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }
    );

    const text = await response.text();
    if (text.trim().startsWith("<")) return;
    const data = JSON.parse(text);

    if (!response.ok || !data.success) {
      throw new Error(
        data.message || "Unable to load shop."
      );
    }

    setShop(data.shop);
  };

  // --------------------------------------------------
  // LOAD REPORT
  // --------------------------------------------------

  const loadReport = async () => {
    const response = await fetch(
      `${API_URL}/api/admin/reports`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }
    );

    const text = await response.text();
    if (text.trim().startsWith("<")) return;
    const data = JSON.parse(text);

    if (!response.ok || !data.success) {
      throw new Error(
        data.message || "Unable to load report."
      );
    }

    setReport(data.report);
  };

  // --------------------------------------------------
  // LOAD ALL
  // --------------------------------------------------

  const loadAll = async () => {
    try {
      setError("");

      await Promise.all([
        loadDashboard(),
        loadOrders(),
        loadQueue(),
        loadShop(),
        loadReport(),
      ]);
    } catch (err) {
      console.error(err);

      if (
        err.message?.includes("sign-in") ||
        err.message?.includes("Unauthorized")
      ) {
        logout();
        return;
      }

      setError(
        err.message || "Unable to load admin data."
      );
    }
  };

  // --------------------------------------------------
  // LOGIN
  // --------------------------------------------------

  const login = async (event) => {
    event.preventDefault();

    setLoading(true);
    setError("");

    try {
      const response = await fetch(
        `${API_URL}/api/admin/login`,
        {
          method: "POST",

          headers: {
            "Content-Type": "application/json",
          },

          body: JSON.stringify({
            username,
            password,
          }),
        }
      );

      const text = await response.text();
      if (text.trim().startsWith("<")) throw new Error("API route not implemented.");
      const data = JSON.parse(text);

      if (!response.ok || !data.success) {
        throw new Error(
          data.message || "Invalid username or password."
        );
      }

      sessionStorage.setItem(
        "printqr_admin_token",
        data.token
      );

      setToken(data.token);
      setPassword("");

    } catch (err) {
      setError(
        err.message || "Unable to sign in."
      );
    } finally {
      setLoading(false);
    }
  };

  // --------------------------------------------------
  // LOGOUT
  // --------------------------------------------------

  const logout = async () => {
    try {
      await fetch(
        `${API_URL}/api/admin/logout`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );
    } catch (err) {
      console.error(err);
    }

    sessionStorage.removeItem(
      "printqr_admin_token"
    );

    setToken("");
    setDashboard(null);
    setOrders([]);
    setQueue([]);
    setShop(null);
    setReport(null);
  };

  // --------------------------------------------------
  // INITIAL LOAD
  // --------------------------------------------------

  useEffect(() => {
    if (!token) return;

    const initialLoad = setTimeout(() => {
      loadAll();
    }, 0);

    const interval = setInterval(() => {
      loadDashboard();
      loadOrders();
      loadQueue();
      loadReport();
    }, 5000);

    return () => {
      clearTimeout(initialLoad);
      clearInterval(interval);
    };
  }, [token]);

  // --------------------------------------------------
  // UPDATE ORDER STATUS
  // --------------------------------------------------

  const updateOrderStatus = async (
    jobId,
    status
  ) => {
    try {
      const response = await fetch(
        `${API_URL}/api/admin/orders/${jobId}/status`,
        {
          method: "PATCH",
          headers: authHeaders,

          body: JSON.stringify({
            status,
          }),
        }
      );

      const text = await response.text();
      if (text.trim().startsWith("<")) throw new Error("API route not implemented.");
      const data = JSON.parse(text);

      if (!response.ok || !data.success) {
        throw new Error(
          data.message ||
            "Unable to update order."
        );
      }

      await Promise.all([
        loadOrders(),
        loadQueue(),
        loadDashboard(),
        loadReport(),
      ]);

    } catch (err) {
      alert(err.message);
    }
  };

  // --------------------------------------------------
  // UPDATE PRICING
  // --------------------------------------------------

  const updatePricingValue = (
    section,
    paper,
    type,
    mode,
    value
  ) => {
    setShop((previous) => ({
      ...previous,

      pricing: {
        ...previous.pricing,

        [section]: {
          ...previous.pricing[section],

          [paper]: {
            ...previous.pricing[section][paper],

            [type]: {
              ...previous.pricing[section][paper][type],

              [mode]: Number(value),
            },
          },
        },
      },
    }));
  };

  const updateXeroxValue = (
    paper,
    type,
    value
  ) => {
    setShop((previous) => ({
      ...previous,

      pricing: {
        ...previous.pricing,

        xerox: {
          ...previous.pricing.xerox,

          [paper]: {
            ...previous.pricing.xerox[paper],

            [type]: Number(value),
          },
        },
      },
    }));
  };

  const updateMicroValue = (
    mode,
    value
  ) => {
    setShop((previous) => ({
      ...previous,

      pricing: {
        ...previous.pricing,

        microXerox: {
          ...previous.pricing.microXerox,

          [mode]: Number(value),
        },
      },
    }));
  };

  // --------------------------------------------------
  // SAVE PRICING
  // --------------------------------------------------

  const savePricing = async () => {
    try {
      setSavingPricing(true);

      const response = await fetch(
        `${API_URL}/api/admin/shop/${SHOP_ID}/pricing`,
        {
          method: "PUT",
          headers: authHeaders,

          body: JSON.stringify({
            pricing: shop.pricing,
          }),
        }
      );

      const text = await response.text();
      if (text.trim().startsWith("<")) throw new Error("API route not implemented.");
      const data = JSON.parse(text);

      if (!response.ok || !data.success) {
        throw new Error(
          data.message ||
            "Unable to save pricing."
        );
      }

      alert("Pricing saved successfully.");

    } catch (err) {
      alert(err.message);
    } finally {
      setSavingPricing(false);
    }
  };

  // --------------------------------------------------
  // SAVE SHOP
  // --------------------------------------------------

  const saveShop = async () => {
    try {
      setSavingShop(true);

      const response = await fetch(
        `${API_URL}/api/admin/shop/${SHOP_ID}`,
        {
          method: "PUT",
          headers: authHeaders,

          body: JSON.stringify({
            name: shop.name,
            address: shop.address,
            phone: shop.phone,
            active: shop.active,
          }),
        }
      );

      const text = await response.text();
      if (text.trim().startsWith("<")) throw new Error("API route not implemented.");
      const data = JSON.parse(text);

      if (!response.ok || !data.success) {
        throw new Error(
          data.message ||
            "Unable to save shop settings."
        );
      }

      setShop(data.shop);

      alert("Shop settings saved.");

    } catch (err) {
      alert(err.message);
    } finally {
      setSavingShop(false);
    }
  };

  // ==================================================
  // LOGIN SCREEN
  // ==================================================

  if (!token) {
    return (
      <main className="admin-login-page">

        <div className="admin-login-card">

          <div className="brand">
            Print<span>QR</span>
          </div>

          <div className="admin-label">
            SHOP ADMIN
          </div>

          <h1>Welcome back</h1>

          <p>
            Manage your printing shop from one place.
          </p>

          {error && (
            <div
              className="payment-error"
              role="alert"
            >
              {error}
            </div>
          )}

          <form onSubmit={login}>

            <label>
              Username

              <input
                value={username}
                onChange={(event) =>
                  setUsername(event.target.value)
                }
                required
              />
            </label>

            <label>
              Password

              <input
                type="password"
                value={password}
                onChange={(event) =>
                  setPassword(event.target.value)
                }
                required
              />
            </label>

            <button
              className="continue-button"
              disabled={loading}
            >
              {loading
                ? "Signing in..."
                : "Sign in"}
            </button>

          </form>

        </div>

      </main>
    );
  }

  // ==================================================
  // ADMIN APPLICATION
  // ==================================================

  return (
    <main className="admin-page">

      {/* HEADER */}

      <header className="admin-header">

        <div>
          <div className="brand">
            Print<span>QR</span>
          </div>

          <small>
            {shop?.name || "Shop Administration"}
          </small>
        </div>

        <button
          className="bill-back"
          onClick={logout}
        >
          Logout
        </button>

      </header>

      {/* NAVIGATION */}

      <nav className="admin-nav">

        {[
          ["dashboard", "Dashboard"],
          ["orders", "Orders"],
          ["queue", "Queue"],
          ["pricing", "Pricing"],
          ["shop", "Shop"],
          ["reports", "Reports"],
        ].map(([key, label]) => (

          <button
            key={key}
            className={
              activeTab === key
                ? "active"
                : ""
            }
            onClick={() =>
              setActiveTab(key)
            }
          >
            {label}
          </button>

        ))}

      </nav>

      <section className="admin-content">

        {error && (
          <div className="payment-error">
            {error}
          </div>
        )}

        {/* ================================================= */}
        {/* DASHBOARD */}
        {/* ================================================= */}

        {activeTab === "dashboard" && (

          <>
            <div className="admin-title">

              <div>
                <span className="status-badge">
                  SHOP001
                </span>

                <h1>Dashboard</h1>

                <p>
                  Today's shop overview.
                </p>
              </div>

              <button
                className="refresh-button"
                onClick={loadAll}
              >
                ↻ Refresh
              </button>

            </div>

            <div className="admin-metrics">

              <article>
                <span>Orders Today</span>
                <strong>
                  {dashboard?.ordersToday ?? 0}
                </strong>
              </article>

              <article>
                <span>Revenue Today</span>
                <strong>
                  ₹
                  {Number(
                    dashboard?.revenueToday || 0
                  ).toFixed(2)}
                </strong>
              </article>

              <article>
                <span>Uploaded Pages</span>
                <strong>
                  {dashboard?.uploadedPagesToday ?? 0}
                </strong>
              </article>

              <article>
                <span>Paid Orders</span>
                <strong>
                  {dashboard?.paidOrders ?? 0}
                </strong>
              </article>

              <article>
                <span>Waiting</span>
                <strong>
                  {dashboard?.queuedOrders ?? 0}
                </strong>
              </article>

              <article>
                <span>Processing</span>
                <strong>
                  {dashboard?.processingOrders ?? 0}
                </strong>
              </article>

              <article>
                <span>Completed</span>
                <strong>
                  {dashboard?.completedOrders ?? 0}
                </strong>
              </article>

              <article>
                <span>Expired</span>
                <strong>
                  {dashboard?.expiredFiles ?? 0}
                </strong>
              </article>

            </div>
          </>

        )}

        {/* ================================================= */}
        {/* ORDERS */}
        {/* ================================================= */}

        {activeTab === "orders" && (

          <section className="admin-panel">

            <div className="admin-panel-header">

              <div>
                <h2>Orders</h2>

                <p>
                  View every customer order.
                </p>
              </div>

              <button
                className="refresh-button"
                onClick={loadOrders}
              >
                ↻ Refresh
              </button>

            </div>

            {orders.length === 0 ? (

              <div className="admin-empty">
                <h3>No orders yet</h3>
                <p>
                  Paid customer orders will appear here.
                </p>
              </div>

            ) : (

              <div className="orders-table-wrapper">

                <table className="orders-table">

                  <thead>
                    <tr>
                      <th>Queue</th>
                      <th>Order</th>
                      <th>Files</th>
                      <th>Pages</th>
                      <th>Amount</th>
                      <th>Payment</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>

                  <tbody>

                    {orders.map((order) => (

                      <tr key={order.jobId}>

                        <td>
                          #
                          {order.queueNumber || "-"}
                        </td>

                        <td>
                          <strong>
                            {order.jobId}
                          </strong>
                        </td>

                        <td>
                          {order.files}
                        </td>

                        <td>
                          {order.totalPages}
                        </td>

                        <td>
                          ₹
                          {Number(
                            order.amount || 0
                          ).toFixed(2)}
                        </td>

                        <td>
                          {order.paymentStatus}
                        </td>

                        <td>
                          <span className="order-status">
                            {order.processingStatus}
                          </span>
                        </td>

                        <td>

                          {order.paymentStatus ===
                            "PAID" && (

                            <select
                              value={
                                order.processingStatus ===
                                "WAITING"
                                  ? "QUEUED"
                                  : order.processingStatus
                              }
                              onChange={(event) =>
                                updateOrderStatus(
                                  order.jobId,
                                  event.target.value
                                )
                              }
                            >
                              <option value="QUEUED">
                                Queued
                              </option>

                              <option value="PROCESSING">
                                Processing
                              </option>

                              <option value="COMPLETED">
                                Completed
                              </option>

                            </select>

                          )}

                        </td>

                      </tr>

                    ))}

                  </tbody>

                </table>

              </div>

            )}

          </section>

        )}

        {/* ================================================= */}
        {/* QUEUE */}
        {/* ================================================= */}

        {activeTab === "queue" && (

          <section className="admin-panel">

            <div className="admin-panel-header">

              <div>
                <h2>Print Queue</h2>

                <p>
                  First-in-first-out customer processing.
                </p>
              </div>

              <span className="queue-count">
                {queue.length} orders
              </span>

            </div>

            {queue.length === 0 ? (

              <div className="admin-empty">
                <h3>Queue is empty</h3>
                <p>
                  New paid orders will appear automatically.
                </p>
              </div>

            ) : (

              <div className="queue-list">

                {queue
                  .sort(
                    (a, b) =>
                      a.queueNumber -
                      b.queueNumber
                  )
                  .map((item) => (

                    <article
                      className="queue-item"
                      key={item.jobId}
                    >

                      <div className="queue-number">
                        #{item.queueNumber}
                      </div>

                      <div className="queue-info">
                        <strong>
                          {item.jobId}
                        </strong>

                        <span>
                          Shop {item.shopId}
                        </span>
                      </div>

                      <div className="queue-pages">
                        <strong>
                          ₹
                          {Number(
                            item.amount || 0
                          ).toFixed(2)}
                        </strong>

                        <span>
                          {item.paymentStatus}
                        </span>
                      </div>

                      <select
                        value={
                          item.processingStatus
                        }
                        onChange={(event) =>
                          updateOrderStatus(
                            item.jobId,
                            event.target.value
                          )
                        }
                      >

                        <option value="QUEUED">
                          Queued
                        </option>

                        <option value="PROCESSING">
                          Processing
                        </option>

                        <option value="COMPLETED">
                          Completed
                        </option>

                      </select>

                    </article>

                  ))}

              </div>

            )}

          </section>

        )}

        {/* ================================================= */}
        {/* PRICING */}
        {/* ================================================= */}

        {activeTab === "pricing" &&
          shop?.pricing && (

          <section className="admin-panel">

            <div className="admin-panel-header">

              <div>
                <h2>Pricing Management</h2>

                <p>
                  Set the prices used for customer billing.
                </p>
              </div>

              <button
                className="continue-button"
                onClick={savePricing}
                disabled={savingPricing}
              >
                {savingPricing
                  ? "Saving..."
                  : "Save Pricing"}
              </button>

            </div>

            <h3>Print</h3>

            <div className="pricing-grid">

              {["A4", "A3", "A5"].map(
                (paper) => (

                  <article
                    className="pricing-card"
                    key={paper}
                  >

                    <h4>{paper}</h4>

                    <div className="pricing-row">
                      <span>B&W Single</span>

                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={
                          shop.pricing.print[
                            paper
                          ].bw.single
                        }
                        onChange={(e) =>
                          updatePricingValue(
                            "print",
                            paper,
                            "bw",
                            "single",
                            e.target.value
                          )
                        }
                      />
                    </div>

                    <div className="pricing-row">
                      <span>B&W Double</span>

                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={
                          shop.pricing.print[
                            paper
                          ].bw.double
                        }
                        onChange={(e) =>
                          updatePricingValue(
                            "print",
                            paper,
                            "bw",
                            "double",
                            e.target.value
                          )
                        }
                      />
                    </div>

                    <div className="pricing-row">
                      <span>Color Single</span>

                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={
                          shop.pricing.print[
                            paper
                          ].color.single
                        }
                        onChange={(e) =>
                          updatePricingValue(
                            "print",
                            paper,
                            "color",
                            "single",
                            e.target.value
                          )
                        }
                      />
                    </div>

                    <div className="pricing-row">
                      <span>Color Double</span>

                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={
                          shop.pricing.print[
                            paper
                          ].color.double
                        }
                        onChange={(e) =>
                          updatePricingValue(
                            "print",
                            paper,
                            "color",
                            "double",
                            e.target.value
                          )
                        }
                      />
                    </div>

                  </article>

                )
              )}

            </div>

            <h3>Xerox</h3>

            <div className="pricing-grid">

              {["A4", "A3", "A5"].map(
                (paper) => (

                  <article
                    className="pricing-card"
                    key={paper}
                  >

                    <h4>{paper}</h4>

                    <div className="pricing-row">
                      <span>B&W</span>

                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={
                          shop.pricing.xerox[
                            paper
                          ].bw
                        }
                        onChange={(e) =>
                          updateXeroxValue(
                            paper,
                            "bw",
                            e.target.value
                          )
                        }
                      />
                    </div>

                    <div className="pricing-row">
                      <span>Color</span>

                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={
                          shop.pricing.xerox[
                            paper
                          ].color
                        }
                        onChange={(e) =>
                          updateXeroxValue(
                            paper,
                            "color",
                            e.target.value
                          )
                        }
                      />
                    </div>

                  </article>

                )
              )}

            </div>

            <h3>Micro Xerox</h3>

            <div className="pricing-grid">

              {[
                ["twoPerSheet", "2 Per Sheet"],
                ["fourPerSheet", "4 Per Sheet"],
                ["sixPerSheet", "6 Per Sheet"],
              ].map(
                ([mode, label]) => (

                  <article
                    className="pricing-card"
                    key={mode}
                  >

                    <h4>{label}</h4>

                    <div className="pricing-row">
                      <span>Price</span>

                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={
                          shop.pricing
                            .microXerox[mode]
                        }
                        onChange={(e) =>
                          updateMicroValue(
                            mode,
                            e.target.value
                          )
                        }
                      />
                    </div>

                  </article>

                )
              )}

            </div>

          </section>

        )}

        {/* ================================================= */}
        {/* SHOP */}
        {/* ================================================= */}

        {activeTab === "shop" && shop && (

          <section className="admin-panel">

            <div className="admin-panel-header">

              <div>
                <h2>Shop Management</h2>

                <p>
                  Manage your shop information.
                </p>
              </div>

              <button
                className="continue-button"
                onClick={saveShop}
                disabled={savingShop}
              >
                {savingShop
                  ? "Saving..."
                  : "Save Shop"}
              </button>

            </div>

            <div className="shop-form">

              <label>
                Shop Name

                <input
                  value={shop.name || ""}
                  onChange={(event) =>
                    setShop({
                      ...shop,
                      name:
                        event.target.value,
                    })
                  }
                />
              </label>

              <label>
                Address

                <textarea
                  value={
                    shop.address || ""
                  }
                  onChange={(event) =>
                    setShop({
                      ...shop,
                      address:
                        event.target.value,
                    })
                  }
                />
              </label>

              <label>
                Phone

                <input
                  value={shop.phone || ""}
                  onChange={(event) =>
                    setShop({
                      ...shop,
                      phone:
                        event.target.value,
                    })
                  }
                />
              </label>

              <label className="shop-active">

                <input
                  type="checkbox"
                  checked={
                    shop.active !== false
                  }
                  onChange={(event) =>
                    setShop({
                      ...shop,
                      active:
                        event.target.checked,
                    })
                  }
                />

                Shop accepting new orders

              </label>

            </div>

          </section>

        )}

        {/* ================================================= */}
        {/* REPORTS */}
        {/* ================================================= */}

        {activeTab === "reports" && (

          <section className="admin-panel">

            <div className="admin-panel-header">

              <div>
                <h2>Daily Report</h2>

                <p>
                  Today's printing shop performance.
                </p>
              </div>

              <button
                className="refresh-button"
                onClick={loadReport}
              >
                ↻ Refresh
              </button>

            </div>

            {report && (

              <>

                <div className="admin-metrics">

                  <article>
                    <span>Date</span>

                    <strong>
                      {report.date}
                    </strong>
                  </article>

                  <article>
                    <span>Orders</span>

                    <strong>
                      {report.orders}
                    </strong>
                  </article>

                  <article>
                    <span>Paid Orders</span>

                    <strong>
                      {report.paidOrders}
                    </strong>
                  </article>

                  <article>
                    <span>Revenue</span>

                    <strong>
                      ₹
                      {Number(
                        report.revenue || 0
                      ).toFixed(2)}
                    </strong>
                  </article>

                  <article>
                    <span>Selected Pages</span>

                    <strong>
                      {report.totalSelectedPages}
                    </strong>
                  </article>

                  <article>
                    <span>Total Files</span>

                    <strong>
                      {report.totalFiles}
                    </strong>
                  </article>

                </div>

                <div className="report-status">

                  <div>
                    <span>Waiting</span>
                    <strong>
                      {report.queue.pending}
                    </strong>
                  </div>

                  <div>
                    <span>Processing</span>
                    <strong>
                      {report.queue.processing}
                    </strong>
                  </div>

                  <div>
                    <span>Completed</span>
                    <strong>
                      {report.queue.completed}
                    </strong>
                  </div>

                </div>

              </>

            )}

          </section>

        )}

      </section>

    </main>
  );
}

export default Admin;