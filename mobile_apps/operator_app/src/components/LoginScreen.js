import React, { useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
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
            <SdasMark size={110} level={62} variant="operator" ripple />

            <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 12 }}>
              <Text style={[styles.appTitle, { letterSpacing: 4 }]}>SDAS</Text>
              <View style={styles.opsTag}><Text style={styles.opsTagText}>OPS</Text></View>
            </View>
            <Text style={styles.appSubtitle}>Smart Dam Alert System  •  Operator Panel</Text>
            <Text style={styles.mottoText}>Control  •  Monitor  •  Respond</Text>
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
                placeholder="Email"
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
              onPress={() => Alert.alert('Operator Support', 'Ask the SDAS administrator to reset your password.')}
            >
              <Text style={styles.forgotText}>Forgot Password?</Text>
            </TouchableOpacity>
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
});
