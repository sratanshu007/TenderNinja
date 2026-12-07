import Ionicons from '@expo/vector-icons/Ionicons';
import * as Notifications from 'expo-notifications';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Modal, NativeModules, Pressable, Text, TurboModuleRegistry, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { AppPlan } from '@/components/PlansSection';
import { Badge, Button, Card } from '@/components/ui';
import { backendFetch } from '@/lib/backendApi';
import { baseLang } from '@/lib/languages';
import { useSession } from '@/lib/session';
import { colors, font, radius } from '@/lib/theme';

export interface InvoiceRow {
  id: string;
  invoice_number: string;
  plan_code: string;
  plan_name: string;
  amount_inr: number;
  razorpay_order_id?: string | null;
  razorpay_payment_id?: string | null;
  status: string;
  created_at: string;
}

type OrderInit = {
  mode: 'order' | 'payment_url';
  key_id?: string;
  order_id?: string;
  amount?: number;
  currency?: string;
  payment_link_url?: string | null;
  payment_link_id?: string | null;
  url?: string;
  customer?: { name?: string; contact?: string };
};

function getSafeWebView(): React.ComponentType<Record<string, unknown>> | null {
  try {
    const hasNative =
      Boolean(TurboModuleRegistry?.get?.('RNCWebViewModule')) ||
      Boolean((NativeModules as Record<string, unknown>)?.RNCWebViewModule);
    if (!hasNative) return null;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('react-native-webview');
    return mod?.WebView ?? null;
  } catch {
    return null;
  }
}

export function InAppPaymentModal({
  plan,
  onClose,
  onSuccess,
}: {
  plan: AppPlan | null;
  onClose: () => void;
  onSuccess?: (invoice: InvoiceRow) => void;
}) {
  const { lang, refresh } = useSession();
  const isHi = baseLang(lang) === 'hi';
  const [stage, setStage] = useState<'summary' | 'checkout' | 'waiting' | 'verifying' | 'done'>('summary');
  const [order, setOrder] = useState<OrderInit | null>(null);
  const [invoice, setInvoice] = useState<InvoiceRow | null>(null);
  const [busy, setBusy] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const WebViewComp = getSafeWebView();

  useEffect(() => {
    setStage('summary');
    setOrder(null);
    setInvoice(null);
    setBusy(false);
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [plan?.code]);

  if (!plan) return null;
  const planName = isHi ? plan.name_hi : plan.name_en;

  const notifySuccess = async (inv: InvoiceRow) => {
    try {
      await Notifications.scheduleNotificationAsync({
        content: {
          title: isHi ? 'भुगतान सफल रहा! 🎉' : 'Payment Successful! 🎉',
          body: isHi
            ? `आपका ${inv.plan_name} प्लान सक्रिय हो गया है। इनवॉइस ${inv.invoice_number} तैयार है।`
            : `Your ${inv.plan_name} plan (₹${inv.amount_inr}) is now active. Invoice ${inv.invoice_number} is ready.`,
        },
        trigger: null,
      });
    } catch {
      // ignore notification permission errors
    }
  };

  const handleVerified = async (inv: InvoiceRow) => {
    if (pollRef.current) clearInterval(pollRef.current);
    setInvoice(inv);
    setStage('done');
    await notifySuccess(inv);
    await refresh();
    onSuccess?.(inv);
  };

  const startPayment = async () => {
    setBusy(true);
    try {
      const res = await backendFetch<OrderInit>('/api/billing/razorpay-order', {
        method: 'POST',
        body: JSON.stringify({ plan_code: plan.code }),
      });
      setOrder(res);
      if (WebViewComp && ((res.mode === 'order' && res.key_id && res.order_id) || res.url || res.payment_link_url)) {
        setStage('checkout');
        if (res.order_id || res.payment_link_id) {
          if (pollRef.current) clearInterval(pollRef.current);
          pollRef.current = setInterval(() => {
            checkOrderStatus(res, true);
          }, 3500);
        }
      } else {
        const payUrl = res.payment_link_url || res.url;
        if (!payUrl) throw new Error('Unable to start Razorpay checkout');
        setStage('waiting');
        await Linking.openURL(payUrl);
        if (res.order_id || res.payment_link_id) {
          if (pollRef.current) clearInterval(pollRef.current);
          pollRef.current = setInterval(() => {
            checkOrderStatus(res, true);
          }, 3500);
        }
      }
    } catch (e) {
      Alert.alert('Razorpay', (e as Error)?.message || 'Could not start payment');
    } finally {
      setBusy(false);
    }
  };

  const checkOrderStatus = async (ord = order, silent = false) => {
    if (!ord) return;
    if (!silent) setBusy(true);
    try {
      const qs = new URLSearchParams({ plan_code: plan.code });
      if (ord.order_id) qs.set('order_id', ord.order_id);
      if (ord.payment_link_id) qs.set('payment_link_id', ord.payment_link_id);
      const res = await backendFetch<{ paid: boolean; invoice?: InvoiceRow }>(
        `/api/billing/order-status?${qs.toString()}`,
      );
      if (res.paid && res.invoice) {
        await handleVerified(res.invoice);
      } else if (!silent) {
        Alert.alert(
          isHi ? 'पुष्टि लंबित है' : 'Payment Pending',
          isHi ? 'भुगतान अभी कन्फ़र्म नहीं हुआ है। पूरा करने के बाद फिर से Verify दबाएं।' : 'Payment not confirmed yet. Complete payment and tap Verify again.',
        );
      }
    } catch (e) {
      if (!silent) Alert.alert('Error', (e as Error)?.message || 'Verification failed');
    } finally {
      if (!silent) setBusy(false);
    }
  };

  const handleWebViewMessage = async (event: { nativeEvent?: { data?: string } }) => {
    const raw = event?.nativeEvent?.data;
    if (!raw) return;
    try {
      const msg = JSON.parse(raw) as {
        type: string;
        razorpay_order_id?: string;
        razorpay_payment_id?: string;
        razorpay_signature?: string;
        error?: string;
      };
      if (msg.type === 'dismiss') {
        setStage('summary');
        return;
      }
      if (msg.type === 'error') {
        Alert.alert('Payment Failed', msg.error || 'Payment could not be completed');
        setStage('summary');
        return;
      }
      if (msg.type === 'success' && msg.razorpay_order_id && msg.razorpay_payment_id && msg.razorpay_signature) {
        setStage('verifying');
        const res = await backendFetch<{ ok: boolean; invoice: InvoiceRow }>('/api/billing/razorpay-verify', {
          method: 'POST',
          body: JSON.stringify({
            plan_code: plan.code,
            razorpay_order_id: msg.razorpay_order_id,
            razorpay_payment_id: msg.razorpay_payment_id,
            razorpay_signature: msg.razorpay_signature,
          }),
        });
        if (res.ok && res.invoice) {
          await handleVerified(res.invoice);
        }
      }
    } catch (e) {
      Alert.alert('Verification Error', (e as Error)?.message || 'Payment verification failed');
      setStage('summary');
    }
  };

  const checkoutHtml = order?.key_id && order?.order_id
    ? `<!DOCTYPE html>
<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><script src="https://checkout.razorpay.com/v1/checkout.js"></script></head>
<body style="margin:0;background:#F3F5FA;display:flex;align-items:center;justify-content:center;height:100vh;font-family:sans-serif;">
<div style="color:#0B1530;font-weight:700;">Opening Razorpay...</div>
<script>
  var rzp = new Razorpay({
    key: ${JSON.stringify(order.key_id)},
    amount: ${Number(order.amount || plan.price_inr * 100)},
    currency: "INR",
    name: "TenderNinja",
    description: ${JSON.stringify(plan.name_en)},
    order_id: ${JSON.stringify(order.order_id)},
    prefill: { name: ${JSON.stringify(order.customer?.name || '')}, contact: ${JSON.stringify(order.customer?.contact || '')} },
    theme: { color: "#0B1530" },
    handler: function (res) {
      window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'success', razorpay_payment_id: res.razorpay_payment_id, razorpay_order_id: res.razorpay_order_id, razorpay_signature: res.razorpay_signature }));
    },
    modal: {
      ondismiss: function () { window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'dismiss' })); }
    }
  });
  rzp.on('payment.failed', function (res) {
    window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'error', error: (res.error && res.error.description) || 'Payment failed' }));
  });
  rzp.open();
</script></body></html>`
    : '';

  return (
    <Modal visible={!!plan} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.navy }} edges={['top', 'left', 'right', 'bottom']}>
        <View style={{ backgroundColor: colors.navy, paddingHorizontal: 18, paddingVertical: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Ionicons name="shield-checkmark" size={20} color={colors.saffron} />
            <Text style={{ color: colors.white, fontSize: 17, fontWeight: '800' }}>
              {isHi ? 'सुरक्षित इन-ऐप भुगतान' : 'In-App Razorpay Checkout'}
            </Text>
          </View>
          <Pressable onPress={onClose} style={{ padding: 6, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.14)' }}>
            <Ionicons name="close" size={20} color={colors.white} />
          </Pressable>
        </View>

        <View style={{ flex: 1, backgroundColor: colors.bg }}>
          {stage === 'checkout' && WebViewComp && (checkoutHtml || order?.url || order?.payment_link_url) ? (
            <View style={{ flex: 1 }}>
              <WebViewComp
                source={checkoutHtml ? { html: checkoutHtml, baseUrl: 'https://checkout.razorpay.com' } : { uri: (order?.url || order?.payment_link_url)! }}
                originWhitelist={['*']}
                onMessage={handleWebViewMessage}
                onShouldStartLoadWithRequest={(req: { url?: string }) => {
                  const u = req.url || '';
                  if (/^(upi|tez|phonepe|paytmmp|gpay|bhim|credpay):\/\//i.test(u)) {
                    Linking.openURL(u).catch(() => null);
                    return false;
                  }
                  return true;
                }}
                javaScriptEnabled
                domStorageEnabled
                startInLoadingState
                renderLoading={() => (
                  <View style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
                    <ActivityIndicator size="large" color={colors.navy} />
                  </View>
                )}
                style={{ flex: 1 }}
              />
              {(order?.order_id || order?.payment_link_id) ? (
                <View style={{ padding: 12, backgroundColor: colors.white, borderTopWidth: 1, borderTopColor: colors.border }}>
                  <Button
                    title={isHi ? 'भुगतान हो गया? Verify करें' : "Paid? Tap to Verify"}
                    variant="saffron"
                    loading={busy}
                    icon="checkmark-circle-outline"
                    onPress={() => checkOrderStatus(order, false)}
                  />
                </View>
              ) : null}
            </View>
          ) : stage === 'verifying' ? (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14 }}>
              <ActivityIndicator size="large" color={colors.navy} />
              <Text style={font.h3}>{isHi ? 'भुगतान सत्यापित हो रहा है...' : 'Verifying your payment...'}</Text>
              <Text style={font.small}>{isHi ? 'कृपया प्रतीक्षा करें' : 'Please wait while we activate your plan'}</Text>
            </View>
          ) : stage === 'waiting' ? (
            <View style={{ flex: 1, padding: 20, justifyContent: 'center', gap: 16 }}>
              <Card>
                <View style={{ alignItems: 'center', gap: 10, paddingVertical: 8 }}>
                  <ActivityIndicator size="large" color={colors.saffron} />
                  <Text style={font.h3}>{isHi ? 'भुगतान की प्रतीक्षा है' : 'Waiting for Payment Confirmation'}</Text>
                  <Text style={[font.small, { textAlign: 'center' }]}>
                    {isHi
                      ? 'Razorpay पर भुगतान पूरा करें। पुष्टि होते ही आपका प्लान अपने आप चालू हो जाएगा।'
                      : 'Complete your payment in Razorpay. Your plan & invoice will activate automatically once verified.'}
                  </Text>
                </View>
                <Button title={isHi ? 'मैंने भुगतान कर दिया — Verify करें' : "I've Paid — Verify Now"} variant="saffron" loading={busy} icon="checkmark-circle-outline" onPress={() => checkOrderStatus(order, false)} />
                {(order?.payment_link_url || order?.url) ? (
                  <Button title={isHi ? 'Razorpay फिर से खोलें' : 'Re-open Razorpay'} variant="secondary" onPress={() => Linking.openURL((order?.payment_link_url || order?.url)!)} />
                ) : null}
              </Card>
            </View>
          ) : stage === 'done' && invoice ? (
            <View style={{ flex: 1, padding: 20, justifyContent: 'center', gap: 16 }}>
              <Card style={{ alignItems: 'center', gap: 10, paddingVertical: 20 }}>
                <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: colors.greenSoft, alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name="checkmark-circle" size={40} color={colors.green} />
                </View>
                <Text style={font.h2}>{isHi ? 'भुगतान सफल! 🎉' : 'Payment Successful! 🎉'}</Text>
                <Text style={[font.small, { textAlign: 'center' }]}>
                  {isHi ? `${invoice.plan_name} प्लान अब सक्रिय है।` : `Your ${invoice.plan_name} plan is now active.`}
                </Text>
                <View style={{ width: '100%', backgroundColor: '#F6F8FC', borderRadius: radius.md, padding: 12, gap: 6, marginTop: 6 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={font.small}>Invoice No.</Text>
                    <Text style={[font.body, { fontWeight: '800', color: colors.navy }]}>{invoice.invoice_number}</Text>
                  </View>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={font.small}>Amount Paid</Text>
                    <Text style={[font.body, { fontWeight: '800', color: colors.green }]}>₹{Number(invoice.amount_inr).toLocaleString('en-IN')}</Text>
                  </View>
                </View>
                <Button title={isHi ? 'होम पर जाएं' : 'Done'} variant="saffron" onPress={onClose} style={{ alignSelf: 'stretch', marginTop: 6 }} />
              </Card>
            </View>
          ) : (
            <View style={{ flex: 1, padding: 20, justifyContent: 'space-between' }}>
              <View style={{ gap: 14 }}>
                <Card>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={font.h2}>{planName}</Text>
                    {plan.badge ? <Badge label={plan.badge} tone="saffron" /> : null}
                  </View>
                  <Text style={{ fontSize: 30, fontWeight: '900', color: colors.navy }}>
                    ₹{Number(plan.price_inr ?? 0).toLocaleString('en-IN')}
                    <Text style={{ fontSize: 13, fontWeight: '600', color: colors.sub }}> / {plan.billing}</Text>
                  </Text>
                  <View style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10, gap: 6 }}>
                    <Text style={font.small}>✓ {plan.keyword_limit} Tender Keywords</Text>
                    <Text style={font.small}>✓ {plan.client_limit ?? 1} Business / Client Profile(s)</Text>
                    <Text style={font.small}>✓ Daily GeM & UP Alerts + Bid Summary</Text>
                    <Text style={font.small}>✓ Instant Invoice & Receipt in App</Text>
                  </View>
                </Card>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4 }}>
                  <Ionicons name="lock-closed" size={16} color={colors.green} />
                  <Text style={font.tiny}>256-bit SSL Encrypted • UPI, Cards, Netbanking via Razorpay</Text>
                </View>
              </View>
              <Button
                title={isHi ? `₹${plan.price_inr} भुगतान करें` : `Pay ₹${Number(plan.price_inr ?? 0).toLocaleString('en-IN')} Now`}
                variant="saffron"
                icon="card-outline"
                loading={busy}
                onPress={startPayment}
              />
            </View>
          )}
        </View>
      </SafeAreaView>
    </Modal>
  );
}
