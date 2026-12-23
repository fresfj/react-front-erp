import { m, AnimatePresence } from 'framer-motion';
import { useRef, useState, useEffect } from 'react';

import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';

import { varAlpha } from 'src/theme/styles';

import { Iconify } from 'src/components/iconify';

// ----------------------------------------------------------------------

const SEARCH_INPUT_PROPS = {
  'aria-label': 'Buscar no cardápio',
  'data-ai-action': 'search-menu',
};

type PublicStoreSearchBarProps = {
  isMobile: boolean;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  activeCategory: string;
  allCategories: string[];
  categoryMenuOpen: boolean;
  onOpenCategoryMenu: (event: React.MouseEvent<HTMLElement>) => void;
};

export function PublicStoreSearchBar({
  isMobile,
  searchQuery,
  onSearchChange,
  activeCategory,
  allCategories,
  categoryMenuOpen,
  onOpenCategoryMenu,
}: PublicStoreSearchBarProps) {
  const [searchExpanded, setSearchExpanded] = useState(Boolean(searchQuery));
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (searchQuery && !searchExpanded) {
      setSearchExpanded(true);
    }
  }, [searchExpanded, searchQuery]);

  useEffect(() => {
    if (isMobile && searchExpanded) {
      const timer = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 60);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [isMobile, searchExpanded]);

  const categoryButton = (
    <Button
      fullWidth
      variant="outlined"
      color="inherit"
      onClick={onOpenCategoryMenu}
      endIcon={
        <Iconify
          icon={categoryMenuOpen ? 'eva:arrow-ios-upward-fill' : 'eva:arrow-ios-downward-fill'}
          width={18}
          sx={{ color: 'primary.main', flexShrink: 0 }}
        />
      }
      sx={{
        height: 44,
        px: { xs: 1.5, sm: 2 },
        justifyContent: 'space-between',
        minWidth: 0,
        bgcolor: 'background.paper',
        borderRadius: 1.5,
        fontWeight: 700,
        color: 'text.primary',
        borderColor: (theme) => varAlpha(theme.vars.palette.grey['500Channel'], 0.24),
      }}
    >
      <Box
        component="span"
        sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
      >
        {activeCategory === 'all' ? allCategories[0] || 'Cardápio' : activeCategory}
      </Box>
    </Button>
  );

  if (!isMobile) {
    return (
      <Box
        display="grid"
        gridTemplateColumns="repeat(2, minmax(0, 1fr))"
        gap={1.25}
        alignItems="center"
      >
        {categoryButton}

        <TextField
          fullWidth
          size="small"
          placeholder="Buscar no cardápio..."
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          inputProps={SEARCH_INPUT_PROPS}
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <Iconify icon="eva:search-fill" sx={{ color: 'primary.main' }} />
              </InputAdornment>
            ),
            endAdornment: searchQuery ? (
              <InputAdornment position="end">
                <IconButton size="small" onClick={() => onSearchChange('')}>
                  <Iconify icon="eva:close-fill" width={16} />
                </IconButton>
              </InputAdornment>
            ) : null,
          }}
          sx={{
            minWidth: 0,
            bgcolor: 'background.paper',
            borderRadius: 1.5,
            '& .MuiOutlinedInput-root': { height: 44, borderRadius: 1.5 },
          }}
        />
      </Box>
    );
  }

  const handleCloseMobileSearch = () => {
    onSearchChange('');
    setSearchExpanded(false);
  };

  return (
    <Box sx={{ position: 'relative', minHeight: 44 }}>
      <AnimatePresence mode="popLayout" initial={false}>
        {searchExpanded ? (
          <m.div
            key="mobile-search-input"
            initial={{ opacity: 0, scaleX: 0.2 }}
            animate={{ opacity: 1, scaleX: 1 }}
            exit={{ opacity: 0, scaleX: 0.2 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            style={{ width: '100%', transformOrigin: 'right center' }}
          >
            <TextField
              fullWidth
              size="small"
              inputRef={inputRef}
              placeholder="Buscar no cardápio..."
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  handleCloseMobileSearch();
                }
              }}
              inputProps={SEARCH_INPUT_PROPS}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <Iconify icon="eva:search-fill" sx={{ color: 'primary.main' }} />
                  </InputAdornment>
                ),
                endAdornment: (
                  <InputAdornment position="end">
                    <IconButton
                      size="small"
                      aria-label={searchQuery ? 'Limpar busca' : 'Fechar busca'}
                      onClick={() => {
                        if (searchQuery) {
                          onSearchChange('');
                          inputRef.current?.focus();
                        } else {
                          setSearchExpanded(false);
                        }
                      }}
                    >
                      <Iconify icon="eva:close-fill" width={18} />
                    </IconButton>
                  </InputAdornment>
                ),
              }}
              sx={{
                bgcolor: 'background.paper',
                borderRadius: 1.5,
                '& .MuiOutlinedInput-root': { height: 44, borderRadius: 1.5 },
              }}
            />
          </m.div>
        ) : (
          <m.div
            key="mobile-category-and-icon"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            style={{ width: '100%' }}
          >
            <Stack direction="row" spacing={1} alignItems="center">
              <Box sx={{ flex: 1, minWidth: 0 }}>{categoryButton}</Box>

              <IconButton
                aria-label="Buscar no cardápio"
                data-ai-action="open-search"
                onClick={() => setSearchExpanded(true)}
                sx={{
                  width: 44,
                  height: 44,
                  flexShrink: 0,
                  borderRadius: 1.5,
                  bgcolor: 'background.paper',
                  border: (theme) =>
                    `1px solid ${varAlpha(theme.vars.palette.grey['500Channel'], 0.24)}`,
                }}
              >
                <Iconify icon="eva:search-fill" width={20} sx={{ color: 'primary.main' }} />
              </IconButton>
            </Stack>
          </m.div>
        )}
      </AnimatePresence>
    </Box>
  );
}
