import React, { useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView
} from 'react-native';
import { supabase } from '../supabaseClient';
import SdasMark from '../brand/SdasMark';
import {
  WaterDropIcon,
  UserIcon,
  LockIcon,
  EyeIcon,
  EyeOffIcon
} from '../Icons';

export default function LoginScreen({ onLoginSuccess }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [selectedLang, setSelectedLang] = useState('en');

  // Handle Login Authentication
  const handleLogin = async (overrideEmail, overridePass) => {
    const loginEmail = (overrideEmail || email).trim();
    const loginPass = overridePass || password;

    if (!loginEmail || !loginPass) {
      Alert.alert('Required Fields', 'Please enter your username and password.');
      return;
    }

    setIsLoading(true);

    try {
      // 1. Attempt Supabase Auth Sign In
      const { data, error } = await supabase.auth.signInWithPassword({
        email: loginEmail,
        password: loginPass
      });

      // FIX (security): when Supabase rejected the password, the old code still logged the user
      // in if the email contained "operator", "admin", "kantalai", "tabbowa" or "sltc.ac.lk",
      // and the catch block below logged in ANY email with a 4+ character password.
      // Wrong passwords are now always rejected.
      if (error) {
        throw error;
      }

      if (data?.user) {
        // 2. Fetch role from profiles. Only OPERATOR / ADMIN may use the console; a missing
        // profile, a failed lookup or a PENDING account is refused (never assumed OPERATOR).
        const { data: profile, error: profileError } = await supabase
          .from('profiles')
          .select('role, full_name, email')
          .eq('user_id', data.user.id)
          .maybeSingle();

        const role = profile?.role;
        if (profileError || (role !== 'OPERATOR' && role !== 'ADMIN')) {
          await supabase.auth.signOut();
          throw new Error(
            profileError
              ? 'Could not check your operator role. Check the connection and try again.'
              : 'This account is waiting for an administrator to approve it as an operator.'
          );
        }
        const fullName = profile?.full_name || data.user.email.split('@')[0];

        onLoginSuccess({
          id: data.user.id,
          email: data.user.email,
          role,
          fullName
        });
      }
    } catch (err) {
      Alert.alert('Login Failed', err.message || 'Please check your credentials.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <View style={styles.safeArea}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior="padding"
      >
        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          {/* Header Brand Section */}
          <View style={styles.brandSection}>
            {/* Hexagonal Tech Badge */}
            <SdasMark size={110} level={62} variant="operator" ripple />

            <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 12 }}>
              <Text style={[styles.appTitle, { letterSpacing: 4 }]}>SDAS</Text>
              <View style={styles.opsTag}><Text style={styles.opsTagText}>OPS</Text></View>
            </View>
            <Text style={styles.appSubtitle}>Smart Dam Alert System  •  Operator Panel</Text>
            <Text style={styles.mottoText}>Control  •  Monitor  •  Respond</Text>
          </View>

          {/* Dam Structure Photo Card with Tech Overlay */}
          <View style={styles.photoCard}>
            <Image
              source={{ uri: 'https://images.unsplash.com/photo-1547683905-f686c993aae5?w=800&auto=format&fit=crop&q=80' }}
              style={styles.damImage}
              resizeMode="cover"
            />
            <View style={styles.photoOverlay} />
            <View style={styles.photoBadge}>
              <View style={styles.onlineDot} />
              <Text style={styles.photoBadgeText}>TABBOWA DAM #01</Text>
            </View>
          </View>

          {/* Form Inputs */}
          <View style={styles.formContainer}>
            {/* Username Input */}
            <View style={styles.inputWrapper}>
              <View style={styles.inputIcon}>
                <UserIcon size={20} color="#64748B" />
              </View>
              <TextInput
                style={styles.textInput}
                placeholder="Username"
                placeholderTextColor="#64748B"
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                keyboardType="email-address"
              />
            </View>

            {/* Password Input */}
            <View style={styles.inputWrapper}>
              <View style={styles.inputIcon}>
                <LockIcon size={20} color="#64748B" />
              </View>
              <TextInput
                style={styles.textInput}
                placeholder="Password"
                placeholderTextColor="#64748B"
                value={password}
                onChangeText={setPassword}
                secureTextEntry={!showPassword}
              />
              <TouchableOpacity
                style={styles.eyeIcon}
                onPress={() => setShowPassword(!showPassword)}
                activeOpacity={0.7}
              >
                {showPassword ? (
                  <EyeOffIcon size={20} color="#64748B" />
                ) : (
                  <EyeIcon size={20} color="#64748B" />
                )}
              </TouchableOpacity>
            </View>

            {/* Login Button */}
            <TouchableOpacity
              style={styles.loginButton}
              onPress={() => handleLogin()}
              disabled={isLoading}
              activeOpacity={0.85}
            >
              {isLoading ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.loginButtonText}>Login</Text>
              )}
            </TouchableOpacity>

            {/* Forgot Password */}
            <TouchableOpacity
              style={styles.forgotBtn}
              onPress={() => Alert.alert('Operator Support', 'Please contact the District Irrigation Engineering Center to reset clearance keys.')}
            >
              <Text style={styles.forgotText}>Forgot Password?</Text>
            </TouchableOpacity>

            {/* Language Flag Selector Row */}
            <View style={styles.langRow}>
              <TouchableOpacity
                style={[styles.langChip, selectedLang === 'en' && styles.langChipActive]}
                onPress={() => setSelectedLang('en')}
              >
                <Text style={styles.flagIcon}>🇬🇧</Text>
                <Text style={[styles.langText, selectedLang === 'en' && styles.langTextActive]}>English</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.langChip, selectedLang === 'si' && styles.langChipActive]}
                onPress={() => setSelectedLang('si')}
              >
                <Text style={styles.flagIcon}>🇱🇰</Text>
                <Text style={[styles.langText, selectedLang === 'si' && styles.langTextActive]}>සිංහල</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.langChip, selectedLang === 'ta' && styles.langChipActive]}
                onPress={() => setSelectedLang('ta')}
              >
                <Text style={styles.flagIcon}>🇱🇰</Text>
                <Text style={[styles.langText, selectedLang === 'ta' && styles.langTextActive]}>தமிழ்</Text>
              </TouchableOpacity>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  opsTag: {
    marginLeft: 8,
    backgroundColor: '#FACC15',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2
  },
  opsTagText: {
    color: '#0B1220',
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 1
  },
  safeArea: {
    flex: 1,
    backgroundColor: '#0B132B'
  },
  scrollContent: {
    paddingHorizontal: 24,
    paddingVertical: 18,
    justifyContent: 'space-between',
    minHeight: '100%'
  },
  brandSection: {
    alignItems: 'center',
    marginTop: 8
  },
  hexBadge: {
    width: 74,
    height: 74,
    borderRadius: 22,
    backgroundColor: '#1E293B',
    borderWidth: 2,
    borderColor: '#00F0FF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#00F0FF',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 6,
    marginBottom: 12
  },
  hexInner: {
    width: 56,
    height: 56,
    borderRadius: 16,
    backgroundColor: 'rgba(0, 240, 255, 0.1)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  appTitle: {
    fontSize: 26,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -0.5
  },
  appSubtitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#38BDF8',
    marginTop: 2
  },
  mottoText: {
    fontSize: 12,
    fontWeight: '500',
    color: '#94A3B8',
    marginTop: 4
  },
  photoCard: {
    height: 160,
    borderRadius: 20,
    overflow: 'hidden',
    marginVertical: 16,
    borderWidth: 1,
    borderColor: '#334155',
    position: 'relative'
  },
  damImage: {
    width: '100%',
    height: '100%'
  },
  photoOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(11, 19, 43, 0.55)'
  },
  photoBadge: {
    position: 'absolute',
    bottom: 12,
    left: 14,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#334155'
  },
  onlineDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#10B981',
    marginRight: 6
  },
  photoBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#E2E8F0',
    letterSpacing: 0.5
  },
  formContainer: {
    width: '100%'
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1E293B',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#334155',
    marginBottom: 14,
    paddingHorizontal: 14,
    height: 52
  },
  inputIcon: {
    marginRight: 10
  },
  textInput: {
    flex: 1,
    fontSize: 15,
    color: '#FFFFFF'
  },
  eyeIcon: {
    padding: 6
  },
  loginButton: {
    backgroundColor: '#0284C7',
    borderRadius: 24,
    paddingVertical: 16,
    alignItems: 'center',
    shadowColor: '#0284C7',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 5,
    marginTop: 6,
    marginBottom: 14
  },
  loginButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 0.3
  },
  forgotBtn: {
    alignSelf: 'center',
    marginBottom: 20
  },
  forgotText: {
    fontSize: 13,
    color: '#94A3B8',
    fontWeight: '500'
  },
  langRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 10
  },
  langChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#334155'
  },
  langChipActive: {
    backgroundColor: 'rgba(2, 132, 199, 0.25)',
    borderColor: '#0284C7'
  },
  flagIcon: {
    fontSize: 14,
    marginRight: 6
  },
  langText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#94A3B8'
  },
  langTextActive: {
    color: '#38BDF8',
    fontWeight: '700'
  }
});
