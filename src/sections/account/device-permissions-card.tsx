import { useRef, useState, useEffect } from 'react';

import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import Divider from '@mui/material/Divider';
import Collapse from '@mui/material/Collapse';
import CardHeader from '@mui/material/CardHeader';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';

import { useBoolean } from 'src/hooks/use-boolean';

import { useTranslate } from 'src/locales';
import {
  type DevicePermissionKey,
  readBrowserPermissionQuery,
  readDevicePermissionGrants,
  type DevicePermissionGrantMap,
} from 'src/lib/device-permissions';

import { toast } from 'src/components/snackbar';
import { Iconify } from 'src/components/iconify';

import {
  requestPosCameraStream,
  resolvePosCameraErrorKey,
} from 'src/sections/pos/pos-camera-access';

// ----------------------------------------------------------------------

const EMPTY_GRANTS: DevicePermissionGrantMap = {
  camera: false,
  notifications: false,
  location: false,
};

async function syncBrowserGrants(): Promise<DevicePermissionGrantMap> {
  return readDevicePermissionGrants({
    notificationPermission: typeof Notification === 'undefined' ? null : Notification.permission,
    query: readBrowserPermissionQuery(),
  });
}

export function DevicePermissionsCard() {
  const { t } = useTranslate('common');
  const openCard = useBoolean(true);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const [granted, setGranted] = useState<DevicePermissionGrantMap>(EMPTY_GRANTS);
  const [cameraPreview, setCameraPreview] = useState(false);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(
    () => () => {
      streamRef.current?.getTracks().forEach((track) => track.stop());
    },
    []
  );

  useEffect(() => {
    let cancelled = false;
    const cleanups: Array<() => void> = [];

    const applyBrowserGrants = async () => {
      const next = await syncBrowserGrants();
      if (cancelled) return;
      setGranted((prev) => ({
        camera: prev.camera || next.camera,
        notifications: prev.notifications || next.notifications,
        location: prev.location || next.location,
      }));
    };

    applyBrowserGrants().catch(() => {});

    const watch = async (name: string) => {
      if (!navigator.permissions?.query) return;
      try {
        const status = await navigator.permissions.query({ name } as PermissionDescriptor);
        if (cancelled) return;
        const onChange = () => {
          applyBrowserGrants().catch(() => {});
        };
        status.addEventListener('change', onChange);
        cleanups.push(() => status.removeEventListener('change', onChange));
      } catch {
        // Safari may reject camera/geolocation permission names.
      }
    };

    watch('camera').catch(() => {});
    watch('geolocation').catch(() => {});
    watch('notifications').catch(() => {});

    return () => {
      cancelled = true;
      cleanups.forEach((cleanup) => cleanup());
    };
  }, []);

  useEffect(() => {
    if (!cameraPreview) return undefined;
    const video = videoRef.current;
    const stream = streamRef.current;
    if (!video || !stream) return undefined;
    video.srcObject = stream;
    video.play().catch(() => {});
    return () => {
      video.srcObject = null;
    };
  }, [cameraPreview]);

  const remaining = (Object.keys(granted) as DevicePermissionKey[]).filter((key) => !granted[key]);

  const markGranted = (key: DevicePermissionKey) => {
    setGranted((prev) => ({ ...prev, [key]: true }));
  };

  const handleCamera = async () => {
    try {
      const stream = await requestPosCameraStream();
      streamRef.current = stream;
      setCameraPreview(true);
      toast.success(t('printer.permissions.cameraGranted', { defaultValue: 'Câmera permitida.' }));
      markGranted('camera');
      window.setTimeout(() => {
        stream.getTracks().forEach((track) => track.stop());
        setCameraPreview(false);
      }, 4000);
    } catch (error) {
      const key = resolvePosCameraErrorKey(error, { isSecureContext: window.isSecureContext });
      toast.error(t(key));
    }
  };

  const handleNotifications = async () => {
    if (typeof Notification === 'undefined') {
      toast.error(
        t('printer.permissions.notificationsUnsupported', {
          defaultValue: 'Este navegador não suporta notificações.',
        })
      );
      return;
    }
    const result = await Notification.requestPermission();
    if (result === 'granted') {
      toast.success(
        t('printer.permissions.notificationsGranted', { defaultValue: 'Notificações permitidas.' })
      );
      markGranted('notifications');
      return;
    }
    toast.error(
      t('printer.permissions.notificationsDenied', {
        defaultValue: 'Permissão de notificações recusada.',
      })
    );
  };

  const handleLocation = async () => {
    if (!navigator.geolocation) {
      toast.error(
        t('printer.permissions.locationUnsupported', {
          defaultValue: 'Este navegador não suporta localização.',
        })
      );
      return;
    }
    navigator.geolocation.getCurrentPosition(
      () => {
        toast.success(
          t('printer.permissions.locationGranted', { defaultValue: 'Localização permitida.' })
        );
        markGranted('location');
      },
      () => {
        toast.error(
          t('printer.permissions.locationDenied', {
            defaultValue: 'Permissão de localização recusada.',
          })
        );
      },
      { enableHighAccuracy: false, timeout: 8000 }
    );
  };

  const rows: Array<{
    key: DevicePermissionKey;
    icon: string;
    title: string;
    hint: string;
    onAllow: () => void;
  }> = [
    {
      key: 'camera',
      icon: 'solar:camera-bold',
      title: t('printer.permissions.camera', { defaultValue: 'Câmera' }),
      hint: t('printer.permissions.cameraHint', {
        defaultValue: 'Ler códigos de barras e produtos',
      }),
      onAllow: handleCamera,
    },
    {
      key: 'notifications',
      icon: 'solar:bell-bold',
      title: t('printer.permissions.notifications', { defaultValue: 'Notificações' }),
      hint: t('printer.permissions.notificationsHint', {
        defaultValue: 'Alertas de vendas e sincronização',
      }),
      onAllow: handleNotifications,
    },
    {
      key: 'location',
      icon: 'solar:map-point-bold',
      title: t('printer.permissions.location', { defaultValue: 'Localização' }),
      hint: t('printer.permissions.locationHint', {
        defaultValue: 'O Android precisa disso para encontrar impressoras próximas',
      }),
      onAllow: handleLocation,
    },
  ];

  return (
    <Card>
      <CardHeader
        title={t('printer.permissions.title', { defaultValue: 'Permitir uma vez' })}
        subheader={t('printer.permissions.subheader', {
          defaultValue: 'Cada item desaparece após você permitir.',
        })}
        action={
          <IconButton onClick={openCard.onToggle}>
            <Iconify
              icon={openCard.value ? 'eva:arrow-ios-upward-fill' : 'eva:arrow-ios-downward-fill'}
            />
          </IconButton>
        }
        sx={{ mb: 3 }}
      />

      <Collapse in={openCard.value}>
        <Divider />
        <Stack spacing={1.5} sx={{ p: 3 }}>
          {remaining.length === 0 && (
            <Typography variant="body2" color="text.secondary">
              {t('printer.permissions.allGranted', {
                defaultValue: 'Todas as permissões desta etapa foram concedidas.',
              })}
            </Typography>
          )}

          {rows
            .filter((row) => !granted[row.key])
            .map((row) => (
              <Stack
                key={row.key}
                direction="row"
                alignItems="center"
                spacing={1.5}
                sx={{
                  p: 1.5,
                  borderRadius: 1.5,
                  border: (theme) => `1px solid ${theme.vars.palette.divider}`,
                }}
              >
                <Iconify icon={row.icon} width={24} />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography variant="subtitle2">{row.title}</Typography>
                  <Typography variant="caption" color="text.secondary">
                    {row.hint}
                  </Typography>
                </Box>
                <Button variant="contained" color="primary" onClick={row.onAllow}>
                  {t('printer.permissions.allow', { defaultValue: 'Permitir' })}
                </Button>
              </Stack>
            ))}

          {cameraPreview && (
            <Box
              component="video"
              ref={videoRef}
              muted
              playsInline
              autoPlay
              sx={{
                width: 1,
                maxHeight: 220,
                borderRadius: 1.5,
                bgcolor: 'common.black',
                objectFit: 'cover',
              }}
            />
          )}
        </Stack>
      </Collapse>
    </Card>
  );
}
