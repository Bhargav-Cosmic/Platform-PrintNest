import {
BrowserRouter,
Routes,
Route,
Navigate
} from "react-router-dom";

import CustomerHome from "./pages/CustomerHome";
import QRCodePage from "./pages/QRCodePage";
import  UploadPage from "./pages/UploadPage";
import PrintSettings from "./pages/PrintSettings";
import Bill from "./pages/Bill";
import Payment from "./pages/Payment";
import PaymentSuccess from "./pages/PaymentSuccess";
import OrderTracking from "./pages/OrderTracking";

import Admin from "./pages/Admin";

function App() {
return ( <BrowserRouter>


  <Routes>

    {/* Customer page */}
    <Route
      path="/shop/:shopId"
      element={<CustomerHome />}
    />

    {/* Shop QR page */}
    <Route
      path="/qr"
      element={<QRCodePage />}
    />
    {/* Upload page */}
     <Route
path="/shop/:shopId/upload"
element={<UploadPage />}
/>
{/* Print settings page */}
<Route 
path='/shop/:shopId/settings' 
element={<PrintSettings />} />
{/* Bill page */}

<Route path='/shop/:shopId/bill'
element={<Bill />}
 />
 {/* Payment page */}
 <Route 
 path='/shop/:shopId/payment'
  element={<Payment />} />
 <Route
 path='/shop/:shopId/payment-success'
 element={<PaymentSuccess />} />
 <Route path='/shop/:shopId/payment-failure'
 element={<UploadPage/>} />
 {/* Order tracking page */}
 <Route
          path="/order-status"
          element={
            <OrderTracking />
          }
        />

 
<Route path="/admin" element={<Admin />} />


    {/* Default route */}
    <Route
      path="*"
      element={
        <Navigate
          to="/shop/SHOP001"
          replace
        />
      }
    />

  </Routes>

</BrowserRouter>


);
}

export default App;
