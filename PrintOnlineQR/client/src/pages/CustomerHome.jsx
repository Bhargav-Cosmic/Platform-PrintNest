import { useParams } from "react-router-dom";

function CustomerHome() {
const { shopId } = useParams();

const handleStartPrinting = () => {
window.location.href = `/shop/${shopId}/upload`;
};

return ( <div className="customer-page">


  {/* Header */}
  <header className="customer-header">
    <div className="brand">
      Print<span>QR</span>
    </div>

    
  </header>

  {/* Hero Section */}
  <main className="hero">

    <div className="hero-content">

      <div className="status-badge">
        ⚡ Fast & Easy Printing
      </div>

      <h1>
        Print smarter.
        <br />
        <span>Skip the queue.</span>
      </h1>

      <p className="hero-description">
        Upload your documents, choose how you want them
        printed, pay online and collect your documents.
      </p>

      <button
        className="start-button"
        onClick={handleStartPrinting}
      >
        <span>📄</span>
       Upload & Print
        <span>→</span>
      </button>

      <p className="no-login">
        No login required
      </p>

    </div>

    {/* Process */}
    <div className="process-card">

      <div className="process-title">
        How it works
      </div>

      <div className="process">

        <div className="process-step">
          <div className="step-icon">
            📤
          </div>

          <div>
            <strong>Upload</strong>
            <p>Your document</p>
          </div>
        </div>

        <div className="arrow">
          →
        </div>

        <div className="process-step">
          <div className="step-icon">
            ⚙️
          </div>

          <div>
            <strong>Customize</strong>
            <p>Print settings</p>
          </div>
        </div>

        <div className="arrow">
          →
        </div>

        <div className="process-step">
          <div className="step-icon">
            💳
          </div>

          <div>
            <strong>Pay</strong>
            <p>Secure payment</p>
          </div>
        </div>

      </div>

    </div>

    {/* Features */}
    <div className="features">

      <div className="feature">
        <span>⚡</span>
        <div>
          <strong>Fast</strong>
          <p>Skip the counter queue</p>
        </div>
      </div>

      <div className="feature">
        <span>🔒</span>
        <div>
          <strong>Secure</strong>
          <p>Your files are temporary</p>
        </div>
      </div>

      <div className="feature">
        <span>🚫</span>
        <div>
          <strong>No Login</strong>
          <p>Start instantly</p>
        </div>
      </div>

    </div>

  </main>

  {/* Footer */}
  <footer>
    PrintQR • Simple. Fast. Secure.
  </footer>

</div>

);
}

export default CustomerHome;
