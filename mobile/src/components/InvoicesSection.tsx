import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { Modal, Pressable, Share, Text, View } from 'react-native';
import type { InvoiceRow } from '@/components/InAppPaymentModal';
import { Badge, Button, Card } from '@/components/ui';
import { backendFetch } from '@/lib/backendApi';
import { dateIN } from '@/lib/format';
import { baseLang } from '@/lib/languages';
import { useSession } from '@/lib/session';
import { colors, font, radius } from '@/lib/theme';

export function InvoicesSection({ refreshKey = 0 }: { refreshKey?: number }) {
  const { lang } = useSession();
  const isHi = baseLang(lang) === 'hi';
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [selected, setSelected] = useState<InvoiceRow | null>(null);

  const load = useCallback(() => {
    backendFetch<{ items: InvoiceRow[] }>('/api/invoices')
      .then((res) => setInvoices(res.items ?? []))
      .catch(() => null);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load, refreshKey]),
  );

  const shareReceipt = async (inv: InvoiceRow) => {
    await Share.share({
      message: `TenderNinja Invoice\nInvoice No: ${inv.invoice_number}\nPlan: ${inv.plan_name}\nAmount: ₹${Number(inv.amount_inr).toLocaleString('en-IN')}\nStatus: PAID\nDate: ${dateIN(inv.created_at)}\nPayment ID: ${inv.razorpay_payment_id || '—'}`,
    }).catch(() => null);
  };

  return (
    <View style={{ gap: 10, marginTop: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={font.h2}>{isHi ? 'बिल और इनवॉइस' : 'Invoices & Receipts'}</Text>
        {invoices.length ? <Badge label={`${invoices.length}`} tone="navy" /> : null}
      </View>

      {invoices.length ? (
        invoices.map((inv) => (
          <Card key={inv.id} onPress={() => setSelected(inv)}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: colors.greenSoft, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="receipt-outline" size={20} color={colors.green} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={font.h3}>{inv.plan_name}</Text>
                <Text style={font.tiny}>
                  {inv.invoice_number} · {dateIN(inv.created_at)}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 4 }}>
                <Text style={{ fontSize: 15, fontWeight: '800', color: colors.navy }}>
                  ₹{Number(inv.amount_inr).toLocaleString('en-IN')}
                </Text>
                <Badge label="PAID" tone="green" />
              </View>
            </View>
          </Card>
        ))
      ) : (
        <Card>
          <Text style={font.small}>
            {isHi ? 'अभी कोई इनवॉइस नहीं है। प्लान लेने के बाद यहाँ रसीद दिखेगी।' : 'No invoices yet. Your payment receipts will appear here.'}
          </Text>
        </Card>
      )}

      <Modal visible={!!selected} transparent animationType="slide" onRequestClose={() => setSelected(null)}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(11,21,48,0.5)', justifyContent: 'flex-end' }} onPress={() => setSelected(null)}>
          <Pressable onPress={() => null} style={{ backgroundColor: colors.white, borderTopLeftRadius: 26, borderTopRightRadius: 26, padding: 20, gap: 12, paddingBottom: 32 }}>
            {selected ? (
              <>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Text style={font.h2}>Tax Invoice / Receipt</Text>
                  <Badge label="PAID" tone="green" />
                </View>
                <View style={{ backgroundColor: '#F6F8FC', borderRadius: radius.md, padding: 14, gap: 8 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={font.small}>Invoice No.</Text>
                    <Text style={[font.body, { fontWeight: '800', color: colors.navy }]}>{selected.invoice_number}</Text>
                  </View>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={font.small}>Plan</Text>
                    <Text style={[font.body, { fontWeight: '700' }]}>{selected.plan_name}</Text>
                  </View>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={font.small}>Date</Text>
                    <Text style={[font.body, { fontWeight: '600' }]}>{dateIN(selected.created_at)}</Text>
                  </View>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={font.small}>Amount Paid</Text>
                    <Text style={[font.body, { fontWeight: '800', color: colors.green }]}>₹{Number(selected.amount_inr).toLocaleString('en-IN')}</Text>
                  </View>
                  {selected.razorpay_payment_id ? (
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                      <Text style={font.small}>Payment ID</Text>
                      <Text style={[font.tiny, { fontWeight: '700' }]}>{selected.razorpay_payment_id}</Text>
                    </View>
                  ) : null}
                </View>
                <Button title={isHi ? 'रसीद शेयर करें' : 'Share Receipt'} icon="share-outline" variant="saffron" onPress={() => shareReceipt(selected)} />
              </>
            ) : null}
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}
