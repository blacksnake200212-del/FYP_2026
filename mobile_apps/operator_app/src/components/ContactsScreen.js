import React, { useState, useEffect, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Alert,
  Modal,
  Linking,
  ActivityIndicator,
  Platform
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  ArrowLeftIcon,
  PhoneCallIcon,
  TrashIcon,
  SendIcon,
  UserIcon,
  ShieldIcon,
  FlameIcon,
  CloudRainIcon,
  ChatBubbleIcon,
  CheckIcon
} from '../Icons';
import { supabase } from '../supabaseClient';
import { logAudit, sendGateCommand, watchCommandStatus } from '../commandService';

const STORAGE_KEY = 'sdas_operator_contacts_v4';
const OLD_STORAGE_KEY = 'sdas_operator_contacts_v3'; // held phone numbers built into older versions

export default function ContactsScreen({ onBack, operatorUser }) {
  const [activeTab, setActiveTab] = useState('ALL'); // 'ALL', 'EMERGENCY', 'PUBLIC'
  const [contacts, setContacts] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [alertMessage, setAlertMessage] = useState('');
  const [loadError, setLoadError] = useState(null);
  const stopWatch = useRef(null);
  const [isSendingAlert, setIsSendingAlert] = useState(false);

  // Add Contact Form State
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newCategory, setNewCategory] = useState('EMERGENCY');
  const [newRole, setNewRole] = useState('OFFICER');
  const [newTier, setNewTier] = useState(1);

  // 1. Initial Load: Local Cache then Supabase Database
  useEffect(() => {
    loadCachedContacts();
    fetchContactsFromSupabase();

    // Realtime channel for synchronized contacts updates across operators
    const channel = supabase
      .channel('operator-contacts-live')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'contacts' },
        () => {
          fetchContactsFromSupabase();
        }
      )
      .subscribe();

    return () => {
      if (stopWatch.current) stopWatch.current();
      supabase.removeChannel(channel);
    };
  }, []);

  const loadCachedContacts = async () => {
    try {
      await AsyncStorage.removeItem(OLD_STORAGE_KEY);
      const cached = JSON.parse((await AsyncStorage.getItem(STORAGE_KEY)) || '[]');
      // Only fill an empty screen: the database answer may already be here
      if (Array.isArray(cached)) setContacts((shown) => (shown.length ? shown : cached.map((c) => ({ ...c, synced: false }))));
    } catch (e) {
      // no saved copy
    }
  };

  const saveContactsLocally = async (items) => {
    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch (e) {
      console.warn('AsyncStorage save error:', e);
    }
  };

  // 2. Fetch from Supabase `public.contacts`
  const fetchContactsFromSupabase = async () => {
    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from('contacts')
        .select('*')
        .order('created_at', { ascending: true });

      if (error) {
        setLoadError(error.message);
      } else {
        const mapped = (data || []).map((item) => ({
          id: String(item.id),
          name: item.name || 'Emergency Contact',
          phone: (item.phone_encrypted || '').replace(/^enc_aes256_/, ''), // old rows carry this prefix
          role: item.role || 'OFFICER',
          category: item.recipient_group === 'PUBLIC' ? 'PUBLIC' : 'EMERGENCY',
          tier: item.tier || 1,
          synced: true
        }));
        setContacts(mapped);
        setLoadError(null);
        await saveContactsLocally(mapped);
      }
    } catch (err) {
      setLoadError(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  // 3. Add Contact Manually (Persisted to Database & Local Cache)
  const handleAddContact = async () => {
    const trimmedName = newName.trim();
    const trimmedPhone = newPhone.trim();

    if (!trimmedName || !trimmedPhone) {
      Alert.alert('Required Fields', 'Please enter a contact name and valid phone number.');
      return;
    }

    if (trimmedPhone.replace(/[^0-9]/g, '').length < 7) {
      Alert.alert('Invalid Phone', 'Please enter a valid phone number (e.g. 0771234567 or +94771234567).');
      return;
    }

    setIsSaving(true);
    let failure = null;
    try {
      const { error } = await supabase.from('contacts').insert([
        {
          name: trimmedName,
          phone_encrypted: trimmedPhone,
          role: newRole,
          recipient_group: newCategory === 'PUBLIC' ? 'PUBLIC' : 'OPERATOR',
          tier: parseInt(newTier, 10) || 1,
          opted_in: true
        }
      ]);
      if (error) failure = error.message;
    } catch (err) {
      failure = err.message || 'network error';
    }
    setIsSaving(false);

    // The form stays open on failure, so nothing typed is lost
    if (failure) {
      Alert.alert('Not Saved', `"${trimmedName}" could not be saved: ${failure}`);
      return;
    }
    setNewName('');
    setNewPhone('');
    setShowAddModal(false);
    logAudit('CONTACT_ADDED', operatorUser, { name: trimmedName, role: newRole });
    fetchContactsFromSupabase();
    Alert.alert('Contact Saved', `"${trimmedName}" is saved. The dam node updates its SMS list every 10 minutes (first 10 contacts).`);
  };

  // 4. Delete Contact
  const handleDelete = (id, name) => {
    Alert.alert('Remove Contact', `Delete "${name}" from emergency directory?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          let failure = null;
          try {
            // select() returns the deleted rows: without permission a delete reports no error but removes nothing
            const { data, error } = await supabase.from('contacts').delete().eq('id', id).select('id');
            if (error) failure = error.message;
            else if (!data || data.length === 0) failure = 'your account could not delete it';
          } catch (e) {
            failure = e.message || 'network error';
          }
          if (failure) {
            Alert.alert('Not Deleted', `"${name}" is still in the list: ${failure}`);
            return;
          }
          logAudit('CONTACT_REMOVED', operatorUser, { name });
          fetchContactsFromSupabase();
        }
      }
    ]);
  };

  // 5. Direct Phone Call
  const handleCall = (phone) => {
    const cleanPhone = phone.replace(/[^0-9+]/g, '');
    Linking.openURL(`tel:${cleanPhone}`).catch(() => {
      Alert.alert('Call', `Dialing ${phone}...`);
    });
  };

  // 6. Direct SMS to Specific Contact (via on-site SIM800L cellular modem or phone app)
  const handleDirectSms = (contact) => {
    const cleanPhone = contact.phone.replace(/[^0-9+]/g, '');
    const defaultText = alertMessage.trim() || 'SDAS Tabbowa Dam: ';
    const smsUrl = Platform.OS === 'ios'
      ? `sms:${cleanPhone}&body=${encodeURIComponent(defaultText)}`
      : `sms:${cleanPhone}?body=${encodeURIComponent(defaultText)}`;

    Alert.alert(
      `SMS to ${contact.name}`,
      `How do you want to text ${cleanPhone}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Test SMS from the dam',
          onPress: () => handleSendSim800lTestSms(contact, cleanPhone)
        },
        {
          text: 'Open SMS on this phone',
          onPress: () => {
            Linking.openURL(smsUrl).catch(() => {
              Alert.alert('SMS Error', `Unable to open SMS app for ${contact.phone}`);
            });
          }
        }
      ]
    );
  };

  const requestNodeSms = async (extra, okText) => {
    if (stopWatch.current) stopWatch.current();
    stopWatch.current = null;
    setIsSendingAlert(true);
    try {
      const result = await sendGateCommand('PREWARN_SMS', operatorUser, 0, extra);
      if (!result.ok) throw new Error(result.message);
      logAudit(extra.test_only ? 'TEST_SMS_REQUESTED' : 'SMS_BROADCAST_REQUESTED', operatorUser, { command_id: result.id });
      stopWatch.current = watchCommandStatus(
        result.id,
        ({ status, message, done }) => {
          if (!done) return;
          setIsSendingAlert(false);
          Alert.alert(status === 'EXECUTED' ? 'SMS Started' : 'SMS Not Confirmed', status === 'EXECUTED' ? okText : message);
        },
        { expiresAt: result.expiresAt }
      );
    } catch (err) {
      setIsSendingAlert(false);
      Alert.alert('SMS Not Sent', err.message || 'network error');
    }
  };

  const handleSendSim800lTestSms = (contact, cleanPhone) =>
    requestNodeSms(
      { test_only: true, target_phone: cleanPhone, target_name: contact.name },
      'The dam node accepted the test. Check the phone to be sure it arrived.'
    );

  // 7. Ask the node to text its whole contact list. The node has one built-in pre-warning text, so the
  // message typed on this screen is only used by "SMS on this phone". Public alerts are sent from
  // the Alerts & SMS screen, never from here.
  const handleDispatchAlertToContacts = () => {
    Alert.alert(
      'Send pre-warning SMS?',
      'The dam node will text its built-in PRE-WARNING message to its contact list (up to 10 numbers). It does not send the text typed here.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Send SMS',
          style: 'destructive',
          onPress: () => requestNodeSms({ test_only: false }, 'The dam node accepted the request. There is no delivery report, so confirm with one contact.')
        }
      ]
    );
  };

  // Launch Native Phone SMS App prefilled with all numbers
  const handleOpenNativeSmsAll = (recipients, msg) => {
    const phoneList = recipients
      .map((c) => c.phone.replace(/[^0-9+]/g, ''))
      .filter(Boolean)
      .join(Platform.OS === 'ios' ? '&addresses=' : ',');

    const smsUrl = Platform.OS === 'ios'
      ? `sms:${phoneList}&body=${encodeURIComponent(msg)}`
      : `sms:${phoneList}?body=${encodeURIComponent(msg)}`;

    Linking.openURL(smsUrl).catch(() => {
      Alert.alert('SMS App', 'Unable to open native SMS composer.');
    });
  };

  const filteredContacts = activeTab === 'ALL' ? contacts : contacts.filter((c) => c.category === activeTab);

  const getRoleIcon = (role) => {
    switch (role) {
      case 'POLICE':
        return (
          <View style={[styles.avatarBox, { backgroundColor: '#1E3A8A' }]}>
            <ShieldIcon size={20} color="#60A5FA" />
          </View>
        );
      case 'FIRE_RESCUE':
        return (
          <View style={[styles.avatarBox, { backgroundColor: '#7F1D1D' }]}>
            <FlameIcon size={20} color="#F87171" />
          </View>
        );
      case 'MET_DEPT':
        return (
          <View style={[styles.avatarBox, { backgroundColor: '#075985' }]}>
            <CloudRainIcon size={20} color="#38BDF8" />
          </View>
        );
      default:
        return (
          <View style={[styles.avatarBox, { backgroundColor: '#1E293B' }]}>
            <UserIcon size={20} color="#38BDF8" />
          </View>
        );
    }
  };

  return (
    <View style={styles.safeArea}>
      {/* Top Header */}
      <View style={styles.header}>
        {onBack ? (
          <TouchableOpacity style={styles.backButton} onPress={onBack} activeOpacity={0.7}>
            <ArrowLeftIcon size={22} color="#FFFFFF" />
          </TouchableOpacity>
        ) : (
          <View style={{ width: 40 }} />
        )}
        <View style={{ alignItems: 'center', flex: 1, marginHorizontal: 6 }}>
          <Text style={[styles.headerTitle, { textAlign: 'center' }]} numberOfLines={2}>Emergency Contacts & Messaging</Text>
          <Text style={[styles.headerSub, { textAlign: 'center' }]} numberOfLines={1}>{loadError ? 'Saved copy, not up to date' : `${contacts.length} contact${contacts.length === 1 ? '' : 's'}`}</Text>
        </View>
        <TouchableOpacity
          style={styles.refreshButton}
          onPress={fetchContactsFromSupabase}
          activeOpacity={0.7}
        >
          {isLoading ? (
            <ActivityIndicator size="small" color="#38BDF8" />
          ) : (
            <Text style={{ fontSize: 16 }}>🔄</Text>
          )}
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Tab Switcher Pills */}
        <View style={styles.tabPillsRow}>
          <TouchableOpacity
            style={[styles.tabPill, activeTab === 'ALL' && styles.tabPillActive]}
            onPress={() => setActiveTab('ALL')}
            activeOpacity={0.8}
          >
            <Text style={[styles.tabPillText, activeTab === 'ALL' && styles.tabPillTextActive]}>
              All ({contacts.length})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.tabPill, activeTab === 'EMERGENCY' && styles.tabPillActive]}
            onPress={() => setActiveTab('EMERGENCY')}
            activeOpacity={0.8}
          >
            <Text style={[styles.tabPillText, activeTab === 'EMERGENCY' && styles.tabPillTextActive]}>
              Emergency ({contacts.filter((c) => c.category === 'EMERGENCY').length})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.tabPill, activeTab === 'PUBLIC' && styles.tabPillActive]}
            onPress={() => setActiveTab('PUBLIC')}
            activeOpacity={0.8}
          >
            <Text style={[styles.tabPillText, activeTab === 'PUBLIC' && styles.tabPillTextActive]}>
              Public ({contacts.filter((c) => c.category === 'PUBLIC').length})
            </Text>
          </TouchableOpacity>
        </View>

        {/* Action Header: Add Contact Button */}
        <View style={styles.directoryHeaderRow}>
          <View style={{ flex: 1, marginRight: 8 }}>
            <Text style={styles.directoryTitle}>
              {activeTab === 'ALL'
                ? 'All contacts'
                : activeTab === 'EMERGENCY'
                ? 'First Responders Directory'
                : 'Public & Community Leaders'}
            </Text>
            <Text style={styles.directorySub}>
              {loadError ? `Could not load the list: ${loadError}` : 'The dam node texts the first 10'}
            </Text>
          </View>

          <TouchableOpacity
            style={styles.addContactBtn}
            onPress={() => {
              setNewCategory(activeTab === 'PUBLIC' ? 'PUBLIC' : 'EMERGENCY');
              setShowAddModal(true);
            }}
            activeOpacity={0.8}
          >
            <Text style={styles.addContactText}>+ Add Contact</Text>
          </TouchableOpacity>
        </View>

        {/* Contacts List */}
        <View style={styles.contactList}>
          {filteredContacts.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={{ fontSize: 28, marginBottom: 6 }}>📇</Text>
              <Text style={styles.emptyTitle}>No Contacts in this Category</Text>
              <Text style={styles.emptyDesc}>
                Tap "+ Add Contact" to save a phone number.
              </Text>
            </View>
          ) : (
            filteredContacts.map((c) => (
              <View key={c.id} style={styles.contactCard}>
                <View style={styles.contactLeft}>
                  {getRoleIcon(c.role)}
                  <View style={{ marginLeft: 12, flex: 1 }}>
                    <View style={styles.nameRow}>
                      <Text style={styles.contactName} numberOfLines={1}>{c.name}</Text>
                      <View style={styles.tierBadge}>
                        <Text style={styles.tierBadgeText}>T{c.tier || 1}</Text>
                      </View>
                    </View>
                    <Text style={styles.contactPhone}>{c.phone}</Text>
                    <View style={styles.roleRow}>
                      <Text style={styles.roleTag}>{c.role}</Text>
                      {c.synced && (
                        <View style={styles.syncedChip}>
                          <CheckIcon size={10} color="#10B981" />
                          <Text style={styles.syncedText}>Saved</Text>
                        </View>
                      )}
                    </View>
                  </View>
                </View>

                {/* Actions: Call, Direct SMS, Delete */}
                <View style={styles.contactActions}>
                  <TouchableOpacity
                    style={styles.callButton}
                    onPress={() => handleCall(c.phone)}
                    activeOpacity={0.7}
                  >
                    <PhoneCallIcon size={18} color="#10B981" />
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.smsButton}
                    onPress={() => handleDirectSms(c)}
                    activeOpacity={0.7}
                  >
                    <ChatBubbleIcon size={18} color="#38BDF8" />
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.deleteButton}
                    onPress={() => handleDelete(c.id, c.name)}
                    activeOpacity={0.7}
                  >
                    <TrashIcon size={18} color="#EF4444" />
                  </TouchableOpacity>
                </View>
              </View>
            ))
          )}
        </View>

        {/* Send Emergency Broadcast to Contacts Section */}
        <View style={styles.broadcastSection}>
          <View style={styles.broadcastHeader}>
            <View style={{ flex: 1, marginRight: 8 }}>
              <Text style={styles.broadcastTitle}>Text the contacts</Text>
              <Text style={styles.broadcastSub}>
                From this phone with your own message, or from the dam with its built-in pre-warning.
              </Text>
            </View>
            <View style={styles.countBadge}>
              <Text style={styles.countBadgeText}>{filteredContacts.length} contact{filteredContacts.length === 1 ? '' : 's'}</Text>
            </View>
          </View>

          {/* Quick Message Templates */}
          <Text style={styles.templateLabel}>Quick Templates:</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.templatesScroll}>
            <TouchableOpacity
              style={[styles.templateChip, { borderColor: '#EF4444' }]}
              onPress={() =>
                setAlertMessage(
                  'SDAS Tabbowa Dam: DANGER. Move to higher ground now. Do not cross moving water.'
                )
              }
            >
              <Text style={[styles.templateChipText, { color: '#F87171' }]}>🚨 Danger</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.templateChip, { borderColor: '#F59E0B' }]}
              onPress={() =>
                setAlertMessage(
                  'SDAS Tabbowa Dam: the water level is rising. Stay alert and keep away from the river.'
                )
              }
            >
              <Text style={[styles.templateChipText, { color: '#FBBF24' }]}>⚠️ Pre-warning</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.templateChip, { borderColor: '#10B981' }]}
              onPress={() =>
                setAlertMessage(
                  'SDAS Tabbowa Dam: all clear. The water level is back to normal.'
                )
              }
            >
              <Text style={[styles.templateChipText, { color: '#34D399' }]}>✓ All Clear</Text>
            </TouchableOpacity>
          </ScrollView>

          {/* Alert Message Textarea */}
          <View style={styles.alertInputWrapper}>
            <TextInput
              style={styles.alertInput}
              placeholder="Message for SMS on this phone"
              placeholderTextColor="#64748B"
              value={alertMessage}
              onChangeText={setAlertMessage}
              multiline={true}
              numberOfLines={3}
            />
          </View>

          {/* Dispatch Action Buttons */}
          <View style={styles.dispatchButtonsRow}>
            <TouchableOpacity
              style={[styles.dispatchMainBtn, isSendingAlert && { opacity: 0.6 }]}
              onPress={handleDispatchAlertToContacts}
              disabled={isSendingAlert}
              activeOpacity={0.8}
            >
              {isSendingAlert ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <SendIcon size={18} color="#FFFFFF" />
                  <Text style={styles.dispatchMainText}>
                    Pre-warning from dam
                  </Text>
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.dispatchNativeBtn, (filteredContacts.length === 0 || !alertMessage.trim()) && { opacity: 0.5 }]}
              onPress={() => handleOpenNativeSmsAll(filteredContacts, alertMessage)}
              disabled={filteredContacts.length === 0 || !alertMessage.trim()}
              activeOpacity={0.8}
            >
              <ChatBubbleIcon size={18} color="#38BDF8" />
              <Text style={styles.dispatchNativeText}>SMS on this phone</Text>
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>

      {/* Add Contact Modal */}
      <Modal
        visible={showAddModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowAddModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Add contact</Text>
            <Text style={styles.modalSub}>
              The dam node can text this number in an emergency.
            </Text>

            {/* Target Group Selector */}
            <View style={styles.modalGroupSelector}>
              <TouchableOpacity
                style={[styles.modalGroupBtn, newCategory === 'EMERGENCY' && styles.modalGroupBtnActive]}
                onPress={() => setNewCategory('EMERGENCY')}
              >
                <Text
                  style={[
                    styles.modalGroupText,
                    newCategory === 'EMERGENCY' && styles.modalGroupTextActive
                  ]}
                >
                  Emergency (Responders)
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.modalGroupBtn, newCategory === 'PUBLIC' && styles.modalGroupBtnActive]}
                onPress={() => setNewCategory('PUBLIC')}
              >
                <Text
                  style={[
                    styles.modalGroupText,
                    newCategory === 'PUBLIC' && styles.modalGroupTextActive
                  ]}
                >
                  Public (Leaders)
                </Text>
              </TouchableOpacity>
            </View>

            {/* Full Name Input */}
            <Text style={styles.fieldLabel}>Contact Name / Authority *</Text>
            <TextInput
              style={styles.modalInput}
              placeholder="e.g. Eng. T. Perera / Puttalam Hospital"
              placeholderTextColor="#64748B"
              value={newName}
              onChangeText={setNewName}
            />

            {/* Phone Number Input */}
            <Text style={styles.fieldLabel}>Phone number *</Text>
            <TextInput
              style={styles.modalInput}
              placeholder="e.g. 0771234567 or +94771234567"
              placeholderTextColor="#64748B"
              value={newPhone}
              onChangeText={setNewPhone}
              keyboardType="phone-pad"
            />

            {/* Role Pills */}
            <Text style={styles.fieldLabel}>Role / Department</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.rolePickerScroll}>
              {['OFFICER', 'POLICE', 'FIRE_RESCUE', 'MET_DEPT', 'HOSPITAL', 'PUBLIC_ADMIN', 'COMMUNITY'].map(
                (r) => (
                  <TouchableOpacity
                    key={r}
                    style={[styles.rolePill, newRole === r && styles.rolePillActive]}
                    onPress={() => setNewRole(r)}
                  >
                    <Text style={[styles.rolePillText, newRole === r && styles.rolePillTextActive]}>
                      {r}
                    </Text>
                  </TouchableOpacity>
                )
              )}
            </ScrollView>

            {/* Priority Tier */}
            <Text style={styles.fieldLabel}>Notification Priority</Text>
            <View style={styles.tierSelectorRow}>
              {[
                { tier: 1, label: 'Tier 1 (Critical)' },
                { tier: 2, label: 'Tier 2 (Advisory)' },
                { tier: 3, label: 'Tier 3 (Public)' }
              ].map((t) => (
                <TouchableOpacity
                  key={t.tier}
                  style={[styles.tierBtn, newTier === t.tier && styles.tierBtnActive]}
                  onPress={() => setNewTier(t.tier)}
                >
                  <Text style={[styles.tierBtnText, newTier === t.tier && styles.tierBtnTextActive]}>
                    {t.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* Modal Actions */}
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalCancel}
                onPress={() => setShowAddModal(false)}
                disabled={isSaving}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.modalSave, isSaving && { opacity: 0.6 }]}
                onPress={handleAddContact}
                disabled={isSaving}
              >
                {isSaving ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.modalSaveText}>Save to Database</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#0B132B'
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#0B132B',
    borderBottomWidth: 1,
    borderBottomColor: '#1E293B'
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1E293B'
  },
  refreshButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1E293B'
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#FFFFFF'
  },
  headerSub: {
    fontSize: 11,
    color: '#38BDF8',
    fontWeight: '600',
    marginTop: 2
  },
  container: {
    flex: 1
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 40
  },
  tabPillsRow: {
    flexDirection: 'row',
    backgroundColor: '#1E293B',
    borderRadius: 16,
    padding: 4,
    marginBottom: 16
  },
  tabPill: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: 12
  },
  tabPillActive: {
    backgroundColor: '#0284C7'
  },
  tabPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#94A3B8'
  },
  tabPillTextActive: {
    color: '#FFFFFF'
  },
  directoryHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14
  },
  directoryTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#FFFFFF'
  },
  directorySub: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2
  },
  addContactBtn: {
    backgroundColor: '#0284C7',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    shadowColor: '#0284C7',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 2
  },
  addContactText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800'
  },
  contactList: {
    gap: 10,
    marginBottom: 20
  },
  contactCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#1E293B',
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: '#334155'
  },
  contactLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 8
  },
  avatarBox: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center'
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  contactName: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
    flexShrink: 1
  },
  tierBadge: {
    backgroundColor: '#334155',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 6
  },
  tierBadgeText: {
    color: '#38BDF8',
    fontSize: 9,
    fontWeight: '800'
  },
  contactPhone: {
    fontSize: 12,
    color: '#94A3B8',
    marginTop: 2,
    fontWeight: '600'
  },
  roleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4
  },
  roleTag: {
    fontSize: 10,
    color: '#64748B',
    fontWeight: '600'
  },
  syncedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
    gap: 3
  },
  syncedText: {
    fontSize: 9,
    color: '#10B981',
    fontWeight: '700'
  },
  contactActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  callButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  smsButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(56, 189, 248, 0.15)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  deleteButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  emptyCard: {
    backgroundColor: '#1E293B',
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#334155',
    borderStyle: 'dashed'
  },
  emptyTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#CBD5E1'
  },
  emptyDesc: {
    fontSize: 11,
    color: '#64748B',
    textAlign: 'center',
    marginTop: 4
  },
  broadcastSection: {
    backgroundColor: '#1E293B',
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: '#334155'
  },
  broadcastHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10
  },
  broadcastTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#FFFFFF'
  },
  broadcastSub: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2
  },
  countBadge: {
    backgroundColor: '#0284C7',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8
  },
  countBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800'
  },
  templateLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#94A3B8',
    marginBottom: 6
  },
  templatesScroll: {
    flexDirection: 'row',
    marginBottom: 10
  },
  templateChip: {
    backgroundColor: '#0B132B',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginRight: 8
  },
  templateChipText: {
    fontSize: 11,
    fontWeight: '700'
  },
  alertInputWrapper: {
    backgroundColor: '#0B132B',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#334155',
    padding: 10,
    marginBottom: 12
  },
  alertInput: {
    color: '#FFFFFF',
    fontSize: 13,
    minHeight: 60,
    textAlignVertical: 'top'
  },
  dispatchButtonsRow: {
    flexDirection: 'row',
    gap: 10
  },
  dispatchMainBtn: {
    flex: 2,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#EF4444',
    paddingVertical: 12,
    borderRadius: 12,
    gap: 8,
    shadowColor: '#EF4444',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 2
  },
  dispatchMainText: {
    flexShrink: 1,
    textAlign: 'center',
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800'
  },
  dispatchNativeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#0B132B',
    borderWidth: 1,
    borderColor: '#38BDF8',
    paddingVertical: 12,
    borderRadius: 12,
    gap: 6
  },
  dispatchNativeText: {
    flexShrink: 1,
    color: '#38BDF8',
    fontSize: 12,
    fontWeight: '700'
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(11, 19, 43, 0.85)',
    justifyContent: 'center',
    padding: 18
  },
  modalCard: {
    backgroundColor: '#1E293B',
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: '#334155'
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#FFFFFF'
  },
  modalSub: {
    fontSize: 11,
    color: '#94A3B8',
    marginTop: 2,
    marginBottom: 14
  },
  modalGroupSelector: {
    flexDirection: 'row',
    backgroundColor: '#0B132B',
    borderRadius: 12,
    padding: 3,
    marginBottom: 12
  },
  modalGroupBtn: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: 9
  },
  modalGroupBtnActive: {
    backgroundColor: '#0284C7'
  },
  modalGroupText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748B'
  },
  modalGroupTextActive: {
    color: '#FFFFFF'
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#CBD5E1',
    marginBottom: 4,
    marginTop: 6
  },
  modalInput: {
    backgroundColor: '#0B132B',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    color: '#FFFFFF',
    fontSize: 13,
    borderWidth: 1,
    borderColor: '#334155',
    marginBottom: 6
  },
  rolePickerScroll: {
    flexDirection: 'row',
    marginBottom: 8
  },
  rolePill: {
    backgroundColor: '#0B132B',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#334155',
    marginRight: 6
  },
  rolePillActive: {
    backgroundColor: '#0284C7',
    borderColor: '#0284C7'
  },
  rolePillText: {
    fontSize: 11,
    color: '#94A3B8',
    fontWeight: '600'
  },
  rolePillTextActive: {
    color: '#FFFFFF',
    fontWeight: '700'
  },
  tierSelectorRow: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 16
  },
  tierBtn: {
    flex: 1,
    backgroundColor: '#0B132B',
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#334155'
  },
  tierBtnActive: {
    backgroundColor: 'rgba(56, 189, 248, 0.15)',
    borderColor: '#38BDF8'
  },
  tierBtnText: {
    fontSize: 10,
    color: '#94A3B8',
    fontWeight: '700'
  },
  tierBtnTextActive: {
    color: '#38BDF8'
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 6
  },
  modalCancel: {
    paddingVertical: 10,
    paddingHorizontal: 14
  },
  modalCancelText: {
    color: '#94A3B8',
    fontSize: 13,
    fontWeight: '600'
  },
  modalSave: {
    backgroundColor: '#0284C7',
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center'
  },
  modalSaveText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800'
  }
});
